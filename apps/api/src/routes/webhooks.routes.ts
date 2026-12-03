import { Router } from 'express';
import { Webhook } from 'svix';
import { env } from '../config/env';
import {
  CampaignModel,
  CampaignRecipientModel,
  ContactModel,
  EMAIL_EVENT_TYPES,
  EmailEventModel,
  ReplyModel,
  SuppressionModel,
  type EmailEventType,
} from '../models';

const router = Router();

interface ResendWebhookPayload {
  type: string;
  created_at?: string;
  data?: {
    email_id?: string;
    from?: string;
    to?: string[];
    subject?: string;
    text?: string;
    html?: string;
  };
}

function isDuplicateKeyError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code: number }).code === 11000
  );
}

function extractEmailAddress(raw?: string): string {
  if (!raw) return '';
  const match = raw.match(/<([^>]+)>/);
  return (match?.[1] ?? raw).trim().toLowerCase();
}

router.post('/resend', async (req, res) => {
  if (!env.RESEND_WEBHOOK_SECRET) {
    res.status(503).json({
      success: false,
      error: { code: 'WEBHOOK_NOT_CONFIGURED', message: 'RESEND_WEBHOOK_SECRET is not set' },
    });
    return;
  }

  const svixId = req.header('svix-id');
  const svixTimestamp = req.header('svix-timestamp');
  const svixSignature = req.header('svix-signature');

  if (!svixId || !svixTimestamp || !svixSignature) {
    res.status(400).json({
      success: false,
      error: { code: 'MISSING_WEBHOOK_HEADERS', message: 'Missing Svix signature headers' },
    });
    return;
  }

  const rawBody = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : JSON.stringify(req.body);
  let payload: ResendWebhookPayload;

  try {
    const wh = new Webhook(env.RESEND_WEBHOOK_SECRET);
    wh.verify(rawBody, {
      'svix-id': svixId,
      'svix-timestamp': svixTimestamp,
      'svix-signature': svixSignature,
    });
    payload = JSON.parse(rawBody) as ResendWebhookPayload;
  } catch {
    res.status(401).json({
      success: false,
      error: { code: 'INVALID_SIGNATURE', message: 'Invalid webhook signature' },
    });
    return;
  }

  const occurredAt = payload.created_at ? new Date(payload.created_at) : new Date();

  // Handle inbound replies (Resend email.received when inbound MX is configured)
  if (payload.type === 'email.received') {
    const fromEmail = extractEmailAddress(payload.data?.from);
    const toEmail = extractEmailAddress(payload.data?.to?.[0]);

    if (!fromEmail) {
      res.status(200).json({ success: true, data: { ignored: true, reason: 'missing_sender' } });
      return;
    }

    const latestRecipient = await CampaignRecipientModel.findOne({ email: fromEmail })
      .sort({ sentAt: -1, createdAt: -1 })
      .lean();
    const matchedContact = latestRecipient
      ? null
      : await ContactModel.findOne({ email: fromEmail }).sort({ createdAt: -1 }).lean();

    const workspaceId = latestRecipient?.workspaceId ?? matchedContact?.workspaceId;
    if (!workspaceId) {
      res.status(200).json({
        success: true,
        data: { ignored: true, reason: 'workspace_not_matched' },
      });
      return;
    }

    try {
      await ReplyModel.create({
        workspaceId,
        contactId: latestRecipient?.contactId ?? matchedContact?._id,
        campaignId: latestRecipient?.campaignId,
        fromEmail,
        toEmail: toEmail || undefined,
        subject: payload.data?.subject?.trim() || '(No Subject)',
        textBody: payload.data?.text,
        htmlBody: payload.data?.html,
        svixId,
        isRead: false,
        receivedAt: occurredAt,
      });
    } catch (err) {
      if (isDuplicateKeyError(err)) {
        res.status(200).json({ success: true, data: { duplicate: true } });
        return;
      }
      throw err;
    }

    res.status(200).json({ success: true, data: { received: true, eventType: 'email.received' } });
    return;
  }

  const resendMessageId = payload.data?.email_id;
  if (!resendMessageId || !(EMAIL_EVENT_TYPES as readonly string[]).includes(payload.type)) {
    res.status(200).json({ success: true, data: { ignored: true } });
    return;
  }

  const eventType = payload.type as EmailEventType;
  const recipient = await CampaignRecipientModel.findOne({ resendMessageId });
  if (!recipient) {
    res.status(200).json({ success: true, data: { ignored: true, reason: 'recipient_not_found' } });
    return;
  }

  try {
    await EmailEventModel.create({
      workspaceId: recipient.workspaceId,
      campaignId: recipient.campaignId,
      recipientId: recipient._id,
      resendMessageId,
      svixId,
      eventType,
      payload: payload.data,
      occurredAt,
    });
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      res.status(200).json({ success: true, data: { duplicate: true } });
      return;
    }
    throw err;
  }

  if (eventType === 'email.delivered') {
    const upd = await CampaignRecipientModel.updateOne(
      { _id: recipient._id, status: { $in: ['sent', 'sending'] } },
      { $set: { status: 'delivered', deliveredAt: occurredAt } },
    );
    if (upd.modifiedCount === 1) {
      await CampaignModel.updateOne(
        { _id: recipient.campaignId },
        { $inc: { 'stats.delivered': 1 } },
      );
    }
  } else if (eventType === 'email.bounced') {
    const upd = await CampaignRecipientModel.updateOne(
      { _id: recipient._id, status: { $ne: 'bounced' } },
      { $set: { status: 'bounced', lastError: 'Bounced by recipient mail server' } },
    );
    if (upd.modifiedCount === 1) {
      await CampaignModel.updateOne(
        { _id: recipient.campaignId },
        { $inc: { 'stats.bounced': 1 } },
      );
    }
    await SuppressionModel.updateOne(
      { workspaceId: recipient.workspaceId, email: recipient.email },
      {
        $setOnInsert: {
          workspaceId: recipient.workspaceId,
          email: recipient.email,
          reason: 'bounced',
          sourceCampaignId: recipient.campaignId,
        },
      },
      { upsert: true },
    );
  } else if (eventType === 'email.complained') {
    const upd = await CampaignRecipientModel.updateOne(
      { _id: recipient._id, status: { $ne: 'complained' } },
      { $set: { status: 'complained' } },
    );
    if (upd.modifiedCount === 1) {
      await CampaignModel.updateOne(
        { _id: recipient.campaignId },
        { $inc: { 'stats.complained': 1 } },
      );
    }
    await SuppressionModel.updateOne(
      { workspaceId: recipient.workspaceId, email: recipient.email },
      {
        $setOnInsert: {
          workspaceId: recipient.workspaceId,
          email: recipient.email,
          reason: 'complained',
          sourceCampaignId: recipient.campaignId,
        },
      },
      { upsert: true },
    );
  } else if (eventType === 'email.opened') {
    const firstOpen = await CampaignRecipientModel.findOneAndUpdate(
      { _id: recipient._id, openedAt: { $exists: false } },
      { $set: { openedAt: occurredAt }, $inc: { openCount: 1 } },
    );
    if (firstOpen) {
      await CampaignModel.updateOne({ _id: recipient.campaignId }, { $inc: { 'stats.opened': 1 } });
    } else {
      await CampaignRecipientModel.updateOne({ _id: recipient._id }, { $inc: { openCount: 1 } });
    }
  } else if (eventType === 'email.clicked') {
    const firstClick = await CampaignRecipientModel.findOneAndUpdate(
      { _id: recipient._id, clickedAt: { $exists: false } },
      { $set: { clickedAt: occurredAt }, $inc: { clickCount: 1 } },
    );
    if (firstClick) {
      await CampaignModel.updateOne(
        { _id: recipient.campaignId },
        { $inc: { 'stats.clicked': 1 } },
      );
    } else {
      await CampaignRecipientModel.updateOne({ _id: recipient._id }, { $inc: { clickCount: 1 } });
    }
  }

  res.status(200).json({ success: true, data: { received: true, eventType } });
});

export const webhooksRouter = router;
