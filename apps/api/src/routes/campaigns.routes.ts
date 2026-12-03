import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth';
import {
  CAMPAIGN_STATUSES,
  CampaignModel,
  CampaignRecipientModel,
  ContactModel,
  SuppressionModel,
  TemplateModel,
  WorkspaceModel,
  type ICampaignRecipient,
  type IContact,
  type ISuppression,
} from '../models';
import { createEmailProvider, EmailProviderError } from '../providers';
import {
  EMAIL_SEND_JOB_OPTIONS,
  getCampaignSchedulerQueue,
  getEmailSendQueue,
} from '../queues/emailQueue';
import { generatePersonalizedEmail } from '../services/aiPersonalizer';
import { renderTemplateString } from '../utils/personalization';

const router = Router();
router.use(requireAuth);

const audienceFilterSchema = z
  .object({
    sendToAll: z.boolean().default(false),
    tags: z.array(z.string().trim().toLowerCase().min(1)).max(50).default([]),
    contactIds: z.array(z.string().trim().min(1)).max(500).default([]),
  })
  .refine((af) => af.sendToAll || af.tags.length > 0 || af.contactIds.length > 0, {
    message: 'Select all contacts, at least one tag, or at least one contact',
  });

const createCampaignSchema = z.object({
  name: z.string().trim().min(1, 'Campaign name is required').max(150),
  senderName: z.string().trim().min(1, 'Sender name is required').max(100),
  senderEmail: z.string().trim().toLowerCase().email('Valid sender email is required'),
  replyToEmail: z.string().trim().toLowerCase().email('Invalid reply-to email').optional(),
  templateId: z.string().trim().optional(),
  subject: z.string().trim().min(1, 'Subject is required').max(300),
  htmlBody: z.string().trim().min(1, 'Email body is required').max(200_000),
  textBody: z.string().trim().max(200_000).optional(),
  audienceFilter: audienceFilterSchema,
});

const updateCampaignSchema = createCampaignSchema
  .partial()
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'At least one field must be provided for update',
  });

function buildAudienceQuery(
  workspaceId: string,
  filter: { sendToAll: boolean; tags: string[]; contactIds: Types.ObjectId[] },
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

async function validateContactIds(
  workspaceId: string,
  rawIds: string[],
): Promise<{ ok: true; ids: Types.ObjectId[] } | { ok: false; message: string }> {
  const unique = Array.from(new Set(rawIds));
  for (const id of unique) {
    if (!Types.ObjectId.isValid(id)) {
      return { ok: false, message: `Invalid contact ID: ${id}` };
    }
  }
  const objectIds = unique.map((id) => new Types.ObjectId(id));
  if (objectIds.length > 0) {
    const count = await ContactModel.countDocuments({
      _id: { $in: objectIds },
      workspaceId,
    });
    if (count !== objectIds.length) {
      return { ok: false, message: 'One or more selected contacts were not found in workspace' };
    }
  }
  return { ok: true, ids: objectIds };
}

router.get('/', async (req: AuthenticatedRequest, res) => {
  const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);
  const limit = Math.min(
    50,
    Math.max(1, Number.parseInt(String(req.query.limit ?? '20'), 10) || 20),
  );
  const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';

  const filter: Record<string, unknown> = { workspaceId: req.workspaceId };
  if (status && (CAMPAIGN_STATUSES as readonly string[]).includes(status)) {
    filter.status = status;
  }

  const [campaigns, total] = await Promise.all([
    CampaignModel.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    CampaignModel.countDocuments(filter),
  ]);

  res.json({
    success: true,
    data: campaigns,
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  });
});

router.get('/:id', async (req: AuthenticatedRequest, res) => {
  if (!Types.ObjectId.isValid(String(req.params.id))) {
    res.status(400).json({
      success: false,
      error: { code: 'INVALID_ID', message: 'Invalid campaign ID' },
    });
    return;
  }

  const campaign = await CampaignModel.findOne({
    _id: req.params.id,
    workspaceId: req.workspaceId,
  }).lean();

  if (!campaign) {
    res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'Campaign not found' },
    });
    return;
  }

  res.json({ success: true, data: campaign });
});

router.post('/', async (req: AuthenticatedRequest, res) => {
  const parsed = createCampaignSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid campaign payload',
        details: parsed.error.flatten().fieldErrors,
      },
    });
    return;
  }

  const workspaceId = req.workspaceId!;
  const { templateId, audienceFilter, subject, htmlBody, textBody, ...rest } = parsed.data;

  if (templateId) {
    if (!Types.ObjectId.isValid(templateId)) {
      res.status(400).json({
        success: false,
        error: { code: 'INVALID_TEMPLATE_ID', message: 'Invalid template ID' },
      });
      return;
    }
    const tplExists = await TemplateModel.exists({ _id: templateId, workspaceId });
    if (!tplExists) {
      res.status(404).json({
        success: false,
        error: { code: 'TEMPLATE_NOT_FOUND', message: 'Template not found in workspace' },
      });
      return;
    }
  }

  const contactCheck = await validateContactIds(workspaceId, audienceFilter.contactIds);
  if (!contactCheck.ok) {
    res.status(400).json({
      success: false,
      error: { code: 'INVALID_RECIPIENTS', message: contactCheck.message },
    });
    return;
  }

  const normalizedFilter = {
    sendToAll: audienceFilter.sendToAll,
    tags: Array.from(new Set(audienceFilter.tags)),
    contactIds: contactCheck.ids,
  };

  const totalRecipients = await ContactModel.countDocuments(
    buildAudienceQuery(workspaceId, normalizedFilter),
  );

  const campaign = await CampaignModel.create({
    workspaceId,
    templateId: templateId ? new Types.ObjectId(templateId) : undefined,
    ...rest,
    subjectSnapshot: subject,
    htmlBodySnapshot: htmlBody,
    textBodySnapshot: textBody,
    audienceFilter: normalizedFilter,
    status: 'draft',
    stats: { total: totalRecipients },
  });

  res.status(201).json({ success: true, data: campaign });
});

router.patch('/:id', async (req: AuthenticatedRequest, res) => {
  if (!Types.ObjectId.isValid(String(req.params.id))) {
    res.status(400).json({
      success: false,
      error: { code: 'INVALID_ID', message: 'Invalid campaign ID' },
    });
    return;
  }

  const parsed = updateCampaignSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid campaign update payload',
        details: parsed.error.flatten().fieldErrors,
      },
    });
    return;
  }

  const workspaceId = req.workspaceId!;
  const existing = await CampaignModel.findOne({ _id: req.params.id, workspaceId });
  if (!existing) {
    res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'Campaign not found' },
    });
    return;
  }

  if (existing.status !== 'draft') {
    res.status(400).json({
      success: false,
      error: { code: 'CAMPAIGN_NOT_DRAFT', message: 'Only draft campaigns can be edited' },
    });
    return;
  }

  const { templateId, audienceFilter, subject, htmlBody, textBody, ...rest } = parsed.data;

  if (templateId) {
    if (!Types.ObjectId.isValid(templateId)) {
      res.status(400).json({
        success: false,
        error: { code: 'INVALID_TEMPLATE_ID', message: 'Invalid template ID' },
      });
      return;
    }
    const tplExists = await TemplateModel.exists({ _id: templateId, workspaceId });
    if (!tplExists) {
      res.status(404).json({
        success: false,
        error: { code: 'TEMPLATE_NOT_FOUND', message: 'Template not found in workspace' },
      });
      return;
    }
    existing.templateId = new Types.ObjectId(templateId);
  }

  if (audienceFilter) {
    const contactCheck = await validateContactIds(workspaceId, audienceFilter.contactIds);
    if (!contactCheck.ok) {
      res.status(400).json({
        success: false,
        error: { code: 'INVALID_RECIPIENTS', message: contactCheck.message },
      });
      return;
    }
    existing.audienceFilter = {
      sendToAll: audienceFilter.sendToAll,
      tags: Array.from(new Set(audienceFilter.tags)),
      contactIds: contactCheck.ids,
    };
    const matchingContacts = await ContactModel.find(
      buildAudienceQuery(workspaceId, existing.audienceFilter),
    )
      .select('_id')
      .lean();
    const matchingIds = matchingContacts.map((c: Pick<IContact, '_id'>) => c._id);
    existing.stats.total = matchingIds.length;
    await CampaignRecipientModel.deleteMany({
      campaignId: existing._id,
      workspaceId,
      status: 'pending',
      contactId: { $nin: matchingIds },
    });
  }

  if (rest.name !== undefined) existing.name = rest.name;
  if (rest.senderName !== undefined) existing.senderName = rest.senderName;
  if (rest.senderEmail !== undefined) existing.senderEmail = rest.senderEmail;
  if (rest.replyToEmail !== undefined) existing.replyToEmail = rest.replyToEmail;
  if (subject !== undefined) existing.subjectSnapshot = subject;
  if (htmlBody !== undefined) existing.htmlBodySnapshot = htmlBody;
  if (textBody !== undefined) existing.textBodySnapshot = textBody;

  await existing.save();
  res.json({ success: true, data: existing });
});

router.delete('/:id', async (req: AuthenticatedRequest, res) => {
  if (!Types.ObjectId.isValid(String(req.params.id))) {
    res.status(400).json({
      success: false,
      error: { code: 'INVALID_ID', message: 'Invalid campaign ID' },
    });
    return;
  }

  const deleted = await CampaignModel.findOneAndDelete({
    _id: req.params.id,
    workspaceId: req.workspaceId,
  }).lean();

  if (!deleted) {
    res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'Campaign not found' },
    });
    return;
  }

  res.json({ success: true, data: { id: String(deleted._id) } });
});

router.post('/:id/preview', async (req: AuthenticatedRequest, res) => {
  if (!Types.ObjectId.isValid(String(req.params.id))) {
    res.status(400).json({
      success: false,
      error: { code: 'INVALID_ID', message: 'Invalid campaign ID' },
    });
    return;
  }

  const campaign = await CampaignModel.findOne({
    _id: req.params.id,
    workspaceId: req.workspaceId,
  }).lean();

  if (!campaign) {
    res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'Campaign not found' },
    });
    return;
  }

  let contactData: {
    email: string;
    firstName?: string;
    lastName?: string;
    customFields?: Record<string, string>;
  } = {
    email: 'alex@example.com',
    firstName: 'Alex',
    lastName: 'Rivera',
  };

  const contactId = typeof req.body?.contactId === 'string' ? req.body.contactId : undefined;
  if (contactId) {
    if (!Types.ObjectId.isValid(contactId)) {
      res.status(400).json({
        success: false,
        error: { code: 'INVALID_CONTACT_ID', message: 'Invalid contact ID' },
      });
      return;
    }
    const contact = await ContactModel.findOne({
      _id: contactId,
      workspaceId: req.workspaceId,
    }).lean();
    if (!contact) {
      res.status(404).json({
        success: false,
        error: { code: 'CONTACT_NOT_FOUND', message: 'Contact not found in workspace' },
      });
      return;
    }
    contactData = {
      email: contact.email,
      firstName: contact.firstName,
      lastName: contact.lastName,
      customFields: contact.customFields,
    };
  }

  res.json({
    success: true,
    data: {
      subject: renderTemplateString(campaign.subjectSnapshot, contactData, {
        escapeHtmlValues: false,
      }),
      htmlBody: renderTemplateString(campaign.htmlBodySnapshot, contactData, {
        escapeHtmlValues: true,
      }),
      textBody: campaign.textBodySnapshot
        ? renderTemplateString(campaign.textBodySnapshot, contactData, { escapeHtmlValues: false })
        : undefined,
    },
  });
});

const testSendSchema = z.object({
  recipientEmail: z.string().trim().toLowerCase().email('Valid recipient email is required'),
  contactId: z.string().trim().optional(),
});

router.post('/:id/test-send', async (req: AuthenticatedRequest, res) => {
  if (!Types.ObjectId.isValid(String(req.params.id))) {
    res.status(400).json({
      success: false,
      error: { code: 'INVALID_ID', message: 'Invalid campaign ID' },
    });
    return;
  }

  const parsed = testSendSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid test-send payload',
        details: parsed.error.flatten().fieldErrors,
      },
    });
    return;
  }

  const [campaign, workspace] = await Promise.all([
    CampaignModel.findOne({ _id: req.params.id, workspaceId: req.workspaceId }).lean(),
    WorkspaceModel.findById(req.workspaceId).lean(),
  ]);

  if (!campaign) {
    res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'Campaign not found' },
    });
    return;
  }

  const senderEmail = campaign.senderEmail || workspace?.senderEmail;
  const senderName = campaign.senderName || workspace?.senderName || 'SmartReach';
  if (!senderEmail) {
    res.status(400).json({
      success: false,
      error: {
        code: 'MISSING_SENDER',
        message: 'Campaign or workspace senderEmail is required before sending',
      },
    });
    return;
  }

  let contactData: {
    email: string;
    firstName?: string;
    lastName?: string;
    customFields?: Record<string, string>;
  } = { email: parsed.data.recipientEmail };

  if (parsed.data.contactId) {
    if (!Types.ObjectId.isValid(parsed.data.contactId)) {
      res.status(400).json({
        success: false,
        error: { code: 'INVALID_CONTACT_ID', message: 'Invalid contact ID' },
      });
      return;
    }
    const contact = await ContactModel.findOne({
      _id: parsed.data.contactId,
      workspaceId: req.workspaceId,
    }).lean();
    if (!contact) {
      res.status(404).json({
        success: false,
        error: { code: 'CONTACT_NOT_FOUND', message: 'Contact not found in workspace' },
      });
      return;
    }
    contactData = {
      email: contact.email,
      firstName: contact.firstName,
      lastName: contact.lastName,
      customFields: contact.customFields,
    };
  }

  const subject = renderTemplateString(campaign.subjectSnapshot, contactData, {
    escapeHtmlValues: false,
  });
  const html = renderTemplateString(campaign.htmlBodySnapshot, contactData, {
    escapeHtmlValues: true,
  });
  const text = campaign.textBodySnapshot
    ? renderTemplateString(campaign.textBodySnapshot, contactData, { escapeHtmlValues: false })
    : undefined;

  try {
    const provider = createEmailProvider(workspace?.resendApiKeyEncrypted);
    const result = await provider.sendEmail({
      from: `${senderName} <${senderEmail}>`,
      to: parsed.data.recipientEmail,
      replyTo: campaign.replyToEmail || workspace?.replyToEmail,
      subject,
      html,
      text,
      tags: [
        { name: 'workspaceId', value: String(req.workspaceId) },
        { name: 'campaignId', value: String(campaign._id) },
      ],
    });

    res.json({
      success: true,
      data: {
        messageId: result.messageId,
        provider: result.provider,
        to: parsed.data.recipientEmail,
      },
    });
  } catch (err) {
    if (err instanceof EmailProviderError) {
      res.status(err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 502).json({
        success: false,
        error: {
          code: err.code,
          message: err.message,
        },
      });
      return;
    }
    throw err;
  }
});

router.post('/:id/send', async (req: AuthenticatedRequest, res) => {
  if (!Types.ObjectId.isValid(String(req.params.id))) {
    res.status(400).json({
      success: false,
      error: { code: 'INVALID_ID', message: 'Invalid campaign ID' },
    });
    return;
  }

  const workspaceId = req.workspaceId!;
  const [campaign, workspace] = await Promise.all([
    CampaignModel.findOne({ _id: req.params.id, workspaceId }),
    WorkspaceModel.findById(workspaceId).lean(),
  ]);

  if (!campaign) {
    res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'Campaign not found' },
    });
    return;
  }

  if (campaign.status !== 'draft') {
    res.status(400).json({
      success: false,
      error: {
        code: 'CAMPAIGN_NOT_DRAFT',
        message: `Campaign cannot be launched from "${campaign.status}" state`,
      },
    });
    return;
  }

  const senderEmail = campaign.senderEmail || workspace?.senderEmail;
  if (!senderEmail) {
    res.status(400).json({
      success: false,
      error: {
        code: 'MISSING_SENDER',
        message: 'Campaign or workspace senderEmail is required before sending',
      },
    });
    return;
  }

  const contacts = await ContactModel.find(buildAudienceQuery(workspaceId, campaign.audienceFilter))
    .select('_id email')
    .lean();

  if (contacts.length === 0) {
    res.status(400).json({
      success: false,
      error: { code: 'NO_RECIPIENTS', message: 'No matching contacts found for this campaign' },
    });
    return;
  }

  const suppressedDocs = await SuppressionModel.find({
    workspaceId: campaign.workspaceId,
    email: { $in: contacts.map((c: Pick<IContact, 'email'>) => c.email) },
  })
    .select('email')
    .lean();
  const suppressedSet = new Set(suppressedDocs.map((s: Pick<ISuppression, 'email'>) => s.email));

  const campaignId = String(campaign._id);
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
      // Ignore duplicate key errors if re-trying an interrupted enqueue or pre-personalized recipients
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
    const queue = getEmailSendQueue();
    await queue.addBulk(
      queuedRecipients.map((recipient: Pick<ICampaignRecipient, '_id'>) => ({
        name: 'send-email',
        data: {
          campaignId,
          recipientId: String(recipient._id),
          workspaceId,
        },
        opts: {
          jobId: `send-${campaignId}-${String(recipient._id)}`,
          ...EMAIL_SEND_JOB_OPTIONS,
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

  res.status(202).json({
    success: true,
    data: {
      campaignId,
      status: campaign.status,
      enqueuedCount: queuedRecipients.length,
    },
  });
});

const scheduleCampaignSchema = z.object({
  scheduledAt: z.string().datetime({ message: 'scheduledAt must be a valid ISO 8601 datetime' }),
});

router.post('/:id/schedule', async (req: AuthenticatedRequest, res) => {
  if (!Types.ObjectId.isValid(String(req.params.id))) {
    res.status(400).json({
      success: false,
      error: { code: 'INVALID_ID', message: 'Invalid campaign ID' },
    });
    return;
  }

  const parsed = scheduleCampaignSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid schedule payload',
        details: parsed.error.flatten().fieldErrors,
      },
    });
    return;
  }

  const scheduledDate = new Date(parsed.data.scheduledAt);
  const delayMs = scheduledDate.getTime() - Date.now();
  if (delayMs <= 0) {
    res.status(400).json({
      success: false,
      error: { code: 'INVALID_SCHEDULE_TIME', message: 'scheduledAt must be in the future' },
    });
    return;
  }

  const workspaceId = req.workspaceId!;
  const [campaign, workspace] = await Promise.all([
    CampaignModel.findOne({ _id: req.params.id, workspaceId }),
    WorkspaceModel.findById(workspaceId).lean(),
  ]);

  if (!campaign) {
    res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'Campaign not found' },
    });
    return;
  }

  if (campaign.status !== 'draft') {
    res.status(400).json({
      success: false,
      error: {
        code: 'CAMPAIGN_NOT_DRAFT',
        message: `Cannot schedule a campaign with status "${campaign.status}"`,
      },
    });
    return;
  }

  const senderEmail = campaign.senderEmail || workspace?.senderEmail;
  if (!senderEmail) {
    res.status(400).json({
      success: false,
      error: {
        code: 'MISSING_SENDER',
        message: 'Campaign or workspace senderEmail is required before scheduling',
      },
    });
    return;
  }

  const totalRecipients = await ContactModel.countDocuments(
    buildAudienceQuery(workspaceId, campaign.audienceFilter),
  );
  if (totalRecipients === 0) {
    res.status(400).json({
      success: false,
      error: { code: 'NO_RECIPIENTS', message: 'No matching contacts found for this campaign' },
    });
    return;
  }

  const campaignId = String(campaign._id);
  const schedulerQueue = getCampaignSchedulerQueue();
  await schedulerQueue.add(
    'dispatch-scheduled-campaign',
    { campaignId, workspaceId },
    {
      jobId: `schedule-${campaignId}`,
      delay: delayMs,
      attempts: 3,
      backoff: { type: 'exponential', delay: 5000 },
    },
  );

  campaign.status = 'scheduled';
  campaign.scheduledAt = scheduledDate;
  campaign.stats.total = totalRecipients;
  await campaign.save();

  res.status(202).json({
    success: true,
    data: {
      campaignId,
      status: campaign.status,
      scheduledAt: campaign.scheduledAt,
    },
  });
});

router.post('/:id/cancel', async (req: AuthenticatedRequest, res) => {
  if (!Types.ObjectId.isValid(String(req.params.id))) {
    res.status(400).json({
      success: false,
      error: { code: 'INVALID_ID', message: 'Invalid campaign ID' },
    });
    return;
  }

  const workspaceId = req.workspaceId!;
  const campaign = await CampaignModel.findOne({ _id: req.params.id, workspaceId });
  if (!campaign) {
    res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'Campaign not found' },
    });
    return;
  }

  if (!['draft', 'scheduled', 'queued'].includes(campaign.status)) {
    res.status(400).json({
      success: false,
      error: {
        code: 'CANNOT_CANCEL',
        message: `Cannot cancel campaign with status "${campaign.status}"`,
      },
    });
    return;
  }

  const campaignId = String(campaign._id);
  if (campaign.status === 'scheduled') {
    const schedulerQueue = getCampaignSchedulerQueue();
    const scheduledJob = await schedulerQueue.getJob(`schedule-${campaignId}`);
    if (scheduledJob) {
      await scheduledJob.remove().catch(() => undefined);
    }
  }

  await CampaignRecipientModel.updateMany(
    {
      campaignId: campaign._id,
      workspaceId: campaign.workspaceId,
      status: { $in: ['pending', 'queued'] },
    },
    { $set: { status: 'cancelled' } },
  );

  campaign.status = 'cancelled';
  campaign.stats.queued = 0;
  await campaign.save();

  res.json({
    success: true,
    data: {
      campaignId,
      status: campaign.status,
    },
  });
});

const aiPersonalizeSchema = z.object({
  contactId: z.string().trim().optional(),
  force: z.boolean().default(false),
});

router.post('/:id/ai-personalize', async (req: AuthenticatedRequest, res) => {
  if (!Types.ObjectId.isValid(String(req.params.id))) {
    res.status(400).json({
      success: false,
      error: { code: 'INVALID_ID', message: 'Invalid campaign ID' },
    });
    return;
  }

  const parsed = aiPersonalizeSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid AI personalize payload',
        details: parsed.error.flatten().fieldErrors,
      },
    });
    return;
  }

  const workspaceId = req.workspaceId!;
  const campaign = await CampaignModel.findOne({ _id: req.params.id, workspaceId }).lean();
  if (!campaign) {
    res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'Campaign not found' },
    });
    return;
  }

  if (campaign.status !== 'draft') {
    res.status(400).json({
      success: false,
      error: {
        code: 'CAMPAIGN_NOT_DRAFT',
        message: 'AI personalization can only be generated for draft campaigns',
      },
    });
    return;
  }

  const { contactId, force } = parsed.data;
  const campaignId = String(campaign._id);

  let contacts;
  if (contactId) {
    if (!Types.ObjectId.isValid(contactId)) {
      res.status(400).json({
        success: false,
        error: { code: 'INVALID_CONTACT_ID', message: 'Invalid contact ID' },
      });
      return;
    }
    const single = await ContactModel.findOne({ _id: contactId, workspaceId }).lean();
    if (!single) {
      res.status(404).json({
        success: false,
        error: { code: 'CONTACT_NOT_FOUND', message: 'Contact not found in workspace' },
      });
      return;
    }
    contacts = [single];
  } else {
    contacts = await ContactModel.find(
      buildAudienceQuery(workspaceId, campaign.audienceFilter),
    ).lean();
  }

  if (contacts.length === 0) {
    res.status(400).json({
      success: false,
      error: { code: 'NO_RECIPIENTS', message: 'No matching contacts found for this campaign' },
    });
    return;
  }

  let generatedCount = 0;
  let skippedCount = 0;
  let aiCount = 0;
  let fallbackCount = 0;

  for (const contact of contacts) {
    const existing = await CampaignRecipientModel.findOne({
      campaignId: campaign._id,
      contactId: contact._id,
      workspaceId,
    }).lean();

    if (existing?.personalizedHtmlBody && !force) {
      skippedCount += 1;
      continue;
    }

    const result = await generatePersonalizedEmail({
      campaignName: campaign.name,
      baseSubject: campaign.subjectSnapshot,
      baseHtmlBody: campaign.htmlBodySnapshot,
      contact: {
        email: contact.email,
        firstName: contact.firstName,
        lastName: contact.lastName,
        customFields: contact.customFields,
      },
    });

    await CampaignRecipientModel.findOneAndUpdate(
      { campaignId: campaign._id, contactId: contact._id, workspaceId },
      {
        $set: {
          email: contact.email,
          personalizedSubject: result.subject,
          personalizedHtmlBody: result.htmlBody,
          personalizationSource: result.source,
        },
        $setOnInsert: {
          workspaceId: campaign.workspaceId,
          campaignId: campaign._id,
          contactId: contact._id,
          status: 'pending',
          idempotencyKey: `${campaignId}:${String(contact._id)}`,
        },
      },
      { upsert: true, new: true },
    );

    generatedCount += 1;
    if (result.source === 'ai') aiCount += 1;
    else fallbackCount += 1;
  }

  res.json({
    success: true,
    data: {
      campaignId,
      generatedCount,
      skippedCount,
      aiCount,
      fallbackCount,
    },
  });
});

router.get('/:id/personalized-recipients', async (req: AuthenticatedRequest, res) => {
  if (!Types.ObjectId.isValid(String(req.params.id))) {
    res.status(400).json({
      success: false,
      error: { code: 'INVALID_ID', message: 'Invalid campaign ID' },
    });
    return;
  }

  const recipients = await CampaignRecipientModel.find({
    campaignId: req.params.id,
    workspaceId: req.workspaceId,
  })
    .select('email contactId status personalizedSubject personalizedHtmlBody personalizationSource')
    .sort({ createdAt: 1 })
    .lean();

  res.json({ success: true, data: recipients });
});

const updateRecipientContentSchema = z.object({
  personalizedSubject: z.string().trim().min(1).max(300),
  personalizedHtmlBody: z.string().trim().min(1).max(200_000),
});

router.patch('/:id/recipients/:recipientId', async (req: AuthenticatedRequest, res) => {
  if (
    !Types.ObjectId.isValid(String(req.params.id)) ||
    !Types.ObjectId.isValid(String(req.params.recipientId))
  ) {
    res.status(400).json({
      success: false,
      error: { code: 'INVALID_ID', message: 'Invalid campaign or recipient ID' },
    });
    return;
  }

  const parsed = updateRecipientContentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid recipient content payload',
        details: parsed.error.flatten().fieldErrors,
      },
    });
    return;
  }

  const updated = await CampaignRecipientModel.findOneAndUpdate(
    {
      _id: req.params.recipientId,
      campaignId: req.params.id,
      workspaceId: req.workspaceId,
      status: { $in: ['pending', 'queued'] },
    },
    {
      $set: {
        personalizedSubject: parsed.data.personalizedSubject,
        personalizedHtmlBody: parsed.data.personalizedHtmlBody,
      },
    },
    { new: true },
  ).lean();

  if (!updated) {
    res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'Editable recipient not found' },
    });
    return;
  }

  res.json({ success: true, data: updated });
});

export const campaignsRouter = router;
