import { Queue, UnrecoverableError, Worker, type Job } from 'bullmq';
import Redis from 'ioredis';
import mongoose from 'mongoose';
import {
  CampaignModel,
  CampaignRecipientModel,
  ContactModel,
  createEmailProviderFromConfig,
  EmailProviderError,
  QUEUE_NAMES,
  renderTemplateString,
  SuppressionModel,
  WorkspaceModel,
  type CampaignScheduleJobData,
  type EmailSendJobData,
  type ICampaignRecipient,
  type IContact,
  type ISuppression,
} from '@smartreach/shared';
import { env } from './config/env';

function buildAudienceQuery(
  workspaceId: string,
  filter: { sendToAll: boolean; tags: string[]; contactIds: mongoose.Types.ObjectId[] },
): Record<string, unknown> {
  if (filter.sendToAll) {
    return { workspaceId };
  }
  if (filter.tags.length > 0 && filter.contactIds.length > 0) {
    return {
      workspaceId,
      $or: [{ tags: { $in: filter.tags } }, { _id: { $in: filter.contactIds } }],
    };
  }
  if (filter.tags.length > 0) {
    return { workspaceId, tags: { $in: filter.tags } };
  }
  return { workspaceId, _id: { $in: filter.contactIds } };
}

async function finalizeCampaignIfDone(campaignId: string, workspaceId: string): Promise<void> {
  const remaining = await CampaignRecipientModel.countDocuments({
    campaignId,
    workspaceId,
    status: { $in: ['pending', 'queued', 'sending'] },
  });

  if (remaining === 0) {
    await CampaignModel.updateOne(
      { _id: campaignId, workspaceId, status: { $in: ['queued', 'sending'] } },
      { $set: { status: 'completed', completedAt: new Date() } },
    );
  }
}

async function processEmailSendJob(job: Job<EmailSendJobData>): Promise<void> {
  const { campaignId, recipientId, workspaceId } = job.data;

  // Atomic claim prevents duplicate processing if the same job is delivered twice
  const recipient = await CampaignRecipientModel.findOneAndUpdate(
    {
      _id: recipientId,
      campaignId,
      workspaceId,
      status: 'queued',
      resendMessageId: { $exists: false },
    },
    { $set: { status: 'sending' }, $inc: { attempts: 1 } },
    { new: true },
  );

  if (!recipient) {
    console.log(`[worker] Skipping recipient ${recipientId} (already claimed, sent, or missing)`);
    return;
  }

  try {
    const [campaign, contact, workspace] = await Promise.all([
      CampaignModel.findOne({ _id: campaignId, workspaceId }).lean(),
      ContactModel.findOne({ _id: recipient.contactId, workspaceId }).lean(),
      WorkspaceModel.findById(workspaceId).lean(),
    ]);

    if (!campaign || campaign.status === 'cancelled') {
      await CampaignRecipientModel.updateOne(
        { _id: recipient._id },
        { $set: { status: 'cancelled' } },
      );
      return;
    }

    if (!contact) {
      await CampaignRecipientModel.updateOne(
        { _id: recipient._id },
        { $set: { status: 'failed', lastError: 'Contact not found in workspace' } },
      );
      await CampaignModel.updateOne(
        { _id: campaignId, workspaceId },
        { $inc: { 'stats.failed': 1, 'stats.queued': -1 } },
      );
      await finalizeCampaignIfDone(campaignId, workspaceId);
      return;
    }

    if (campaign.status === 'queued') {
      await CampaignModel.updateOne(
        { _id: campaignId, workspaceId, status: 'queued' },
        { $set: { status: 'sending' } },
      );
    }

    const isSuppressed = await SuppressionModel.exists({
      workspaceId,
      email: recipient.email,
    });
    if (isSuppressed) {
      await CampaignRecipientModel.updateOne(
        { _id: recipient._id },
        { $set: { status: 'suppressed' } },
      );
      await CampaignModel.updateOne(
        { _id: campaignId, workspaceId },
        { $inc: { 'stats.suppressed': 1, 'stats.queued': -1 } },
      );
      await finalizeCampaignIfDone(campaignId, workspaceId);
      return;
    }

    const senderEmail = campaign.senderEmail || workspace?.senderEmail;
    const senderName = campaign.senderName || workspace?.senderName || 'SmartReach';
    if (!senderEmail) {
      throw new EmailProviderError(
        'MISSING_SENDER',
        'Missing senderEmail on campaign and workspace',
        400,
        false,
      );
    }

    const contactData = {
      email: contact.email,
      firstName: contact.firstName,
      lastName: contact.lastName,
      customFields: contact.customFields,
    };

    const subject =
      recipient.personalizedSubject ??
      renderTemplateString(campaign.subjectSnapshot, contactData, {
        escapeHtmlValues: false,
      });
    const html =
      recipient.personalizedHtmlBody ??
      renderTemplateString(campaign.htmlBodySnapshot, contactData, {
        escapeHtmlValues: true,
      });
    const text = campaign.textBodySnapshot
      ? renderTemplateString(campaign.textBodySnapshot, contactData, { escapeHtmlValues: false })
      : undefined;

    const provider = createEmailProviderFromConfig({
      provider: env.EMAIL_PROVIDER,
      resendApiKey: env.RESEND_API_KEY,
      workspaceEncryptedApiKey: workspace?.resendApiKeyEncrypted,
      encryptionKeys: env.ENCRYPTION_KEYS,
    });

    const result = await provider.sendEmail({
      from: `${senderName} <${senderEmail}>`,
      to: recipient.email,
      replyTo: campaign.replyToEmail || workspace?.replyToEmail,
      subject,
      html,
      text,
      idempotencyKey: `smartreach/${campaignId}/${recipientId}`,
      tags: [
        { name: 'workspaceId', value: workspaceId },
        { name: 'campaignId', value: campaignId },
      ],
    });

    await CampaignRecipientModel.updateOne(
      { _id: recipient._id },
      {
        $set: {
          status: 'sent',
          resendMessageId: result.messageId,
          sentAt: new Date(),
        },
      },
    );

    await CampaignModel.updateOne(
      { _id: campaignId, workspaceId },
      { $inc: { 'stats.sent': 1, 'stats.queued': -1 } },
    );

    await finalizeCampaignIfDone(campaignId, workspaceId);

    console.log(
      `[worker] Sent job=${job.id} recipient=${recipient.email} provider=${result.provider} messageId=${result.messageId}`,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const isPermanent = err instanceof EmailProviderError && !err.retryable;
    const maxAttempts = job.opts.attempts ?? 1;
    const hasMoreAttempts = !isPermanent && job.attemptsMade + 1 < maxAttempts;

    if (hasMoreAttempts) {
      await CampaignRecipientModel.updateOne(
        { _id: recipient._id },
        { $set: { status: 'queued', lastError: message } },
      );
      console.warn(
        `[worker] Transient failure job=${job.id} attempt=${job.attemptsMade + 1}/${maxAttempts}: ${message}`,
      );
      throw err;
    }

    await CampaignRecipientModel.updateOne(
      { _id: recipient._id },
      { $set: { status: 'failed', lastError: message } },
    );
    await CampaignModel.updateOne(
      { _id: campaignId, workspaceId },
      { $inc: { 'stats.failed': 1, 'stats.queued': -1 } },
    );
    await finalizeCampaignIfDone(campaignId, workspaceId);

    console.error(
      `[worker] Permanent failure job=${job.id} recipient=${recipient.email}: ${message}`,
    );
    if (isPermanent) {
      throw new UnrecoverableError(message);
    }
    throw err;
  }
}

async function processScheduledCampaignJob(
  job: Job<CampaignScheduleJobData>,
  emailQueue: Queue<EmailSendJobData>,
): Promise<void> {
  const { campaignId, workspaceId } = job.data;
  const campaign = await CampaignModel.findOne({ _id: campaignId, workspaceId });

  if (!campaign || campaign.status !== 'scheduled') {
    console.log(
      `[worker:scheduler] Skipping campaign ${campaignId} (status=${campaign?.status ?? 'missing'})`,
    );
    return;
  }

  const contacts = await ContactModel.find(buildAudienceQuery(workspaceId, campaign.audienceFilter))
    .select('_id email')
    .lean();

  if (contacts.length === 0) {
    campaign.status = 'failed';
    await campaign.save();
    return;
  }

  const suppressedDocs = await SuppressionModel.find({
    workspaceId: campaign.workspaceId,
    email: { $in: contacts.map((c: Pick<IContact, 'email'>) => c.email) },
  })
    .select('email')
    .lean();
  const suppressedSet = new Set(suppressedDocs.map((s: Pick<ISuppression, 'email'>) => s.email));

  const recipientDocs = contacts.map((contact: Pick<IContact, '_id' | 'email'>) => ({
    workspaceId: campaign.workspaceId,
    campaignId: campaign._id,
    contactId: contact._id,
    email: contact.email,
    status: suppressedSet.has(contact.email) ? ('suppressed' as const) : ('queued' as const),
    idempotencyKey: `${campaignId}:${String(contact._id)}`,
  }));

  await CampaignRecipientModel.insertMany(recipientDocs, { ordered: false }).catch(
    (err: unknown) => {
      if (
        !err ||
        typeof err !== 'object' ||
        !('code' in err) ||
        (err as { code: number }).code !== 11000
      ) {
        throw err;
      }
    },
  );

  if (suppressedSet.size > 0) {
    await CampaignRecipientModel.updateMany(
      {
        campaignId: campaign._id,
        workspaceId: campaign.workspaceId,
        status: 'pending',
        email: { $in: Array.from(suppressedSet) },
      },
      { $set: { status: 'suppressed' } },
    );
  }

  await CampaignRecipientModel.updateMany(
    { campaignId: campaign._id, workspaceId: campaign.workspaceId, status: 'pending' },
    { $set: { status: 'queued' } },
  );

  const queuedRecipients = await CampaignRecipientModel.find({
    campaignId: campaign._id,
    workspaceId: campaign.workspaceId,
    status: 'queued',
  })
    .select('_id')
    .lean();

  if (queuedRecipients.length > 0) {
    await emailQueue.addBulk(
      queuedRecipients.map((recipient: Pick<ICampaignRecipient, '_id'>) => ({
        name: 'send-email',
        data: {
          campaignId,
          recipientId: String(recipient._id),
          workspaceId,
        },
        opts: {
          jobId: `send-${campaignId}-${String(recipient._id)}`,
          attempts: 3,
          backoff: { type: 'exponential', delay: 5000 },
        },
      })),
    );
  }

  campaign.status = queuedRecipients.length > 0 ? 'queued' : 'completed';
  campaign.startedAt = new Date();
  if (queuedRecipients.length === 0) {
    campaign.completedAt = new Date();
  }
  campaign.stats.total = contacts.length;
  campaign.stats.queued = queuedRecipients.length;
  campaign.stats.suppressed = suppressedSet.size;
  await campaign.save();

  console.log(
    `[worker:scheduler] Dispatched scheduled campaign ${campaignId} (${queuedRecipients.length} recipients)`,
  );
}

async function bootstrap(): Promise<void> {
  console.log('[worker] Starting SmartReach background worker...');

  await mongoose.connect(env.MONGODB_URI, {
    serverSelectionTimeoutMS: 5000,
  });
  console.log('[worker] Connected to MongoDB');

  const connection = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    retryStrategy: (times) => Math.min(times * 500, 5000),
  });

  connection.on('connect', () => {
    console.log('[worker] Connected to Redis');
  });

  connection.on('ready', () => {
    console.log('[worker] Redis connection ready');
  });

  connection.on('error', (err) => {
    console.error('[worker] Redis connection error:', err.message);
  });

  const emailQueue = new Queue<EmailSendJobData>(QUEUE_NAMES.EMAIL_SEND, { connection });

  const emailWorker = new Worker<EmailSendJobData>(QUEUE_NAMES.EMAIL_SEND, processEmailSendJob, {
    connection,
    concurrency: 1,
    limiter: {
      max: 2,
      duration: 1000,
    },
  });

  const schedulerWorker = new Worker<CampaignScheduleJobData>(
    QUEUE_NAMES.CAMPAIGN_SCHEDULER,
    async (job) => processScheduledCampaignJob(job, emailQueue),
    {
      connection,
      concurrency: 1,
    },
  );

  emailWorker.on('ready', () => {
    console.log(`[worker] BullMQ worker listening on queue "${QUEUE_NAMES.EMAIL_SEND}"`);
  });

  schedulerWorker.on('ready', () => {
    console.log(`[worker] BullMQ worker listening on queue "${QUEUE_NAMES.CAMPAIGN_SCHEDULER}"`);
  });

  emailWorker.on('error', (err) => {
    console.error('[worker] email-send error:', err.message);
  });

  schedulerWorker.on('error', (err) => {
    console.error('[worker] campaign-scheduler error:', err.message);
  });

  const shutdown = async (signal: string) => {
    console.log(`[worker] Received ${signal}, shutting down gracefully...`);
    await emailWorker.close().catch(() => undefined);
    await schedulerWorker.close().catch(() => undefined);
    await emailQueue.close().catch(() => undefined);
    await mongoose.disconnect().catch(() => undefined);
    await connection.quit().catch(() => undefined);
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

void bootstrap();
