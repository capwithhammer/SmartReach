import { Router } from 'express';
import { Types } from 'mongoose';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth';
import {
  CAMPAIGN_STATUSES,
  CampaignModel,
  CampaignRecipientModel,
  type ICampaign,
} from '../models';

const router = Router();
router.use(requireAuth);

function computeRate(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return Number(((numerator / denominator) * 100).toFixed(1));
}

router.get('/overview', async (req: AuthenticatedRequest, res) => {
  const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
  const fromRaw = typeof req.query.from === 'string' ? req.query.from.trim() : '';
  const toRaw = typeof req.query.to === 'string' ? req.query.to.trim() : '';

  const filter: Record<string, unknown> = { workspaceId: req.workspaceId };
  if (status && (CAMPAIGN_STATUSES as readonly string[]).includes(status)) {
    filter.status = status;
  }

  if (fromRaw || toRaw) {
    const createdAt: Record<string, Date> = {};
    if (fromRaw) {
      const fromDate = new Date(fromRaw);
      if (!Number.isNaN(fromDate.getTime())) createdAt.$gte = fromDate;
    }
    if (toRaw) {
      const toDate = new Date(toRaw);
      if (!Number.isNaN(toDate.getTime())) {
        toDate.setHours(23, 59, 59, 999);
        createdAt.$lte = toDate;
      }
    }
    if (Object.keys(createdAt).length > 0) {
      filter.createdAt = createdAt;
    }
  }

  const campaigns = await CampaignModel.find(filter).sort({ createdAt: -1 }).lean<ICampaign[]>();

  const summary = {
    totalCampaigns: campaigns.length,
    totalRecipients: 0,
    sent: 0,
    delivered: 0,
    failed: 0,
    bounced: 0,
    complained: 0,
    opened: 0,
    clicked: 0,
    openRate: 0,
    clickRate: 0,
  };

  const campaignRows = campaigns.map((c: ICampaign) => {
    const s = c.stats ?? {};
    const total = s.total ?? 0;
    const sent = s.sent ?? 0;
    const delivered = s.delivered ?? 0;
    const failed = s.failed ?? 0;
    const bounced = s.bounced ?? 0;
    const complained = s.complained ?? 0;
    const opened = s.opened ?? 0;
    const clicked = s.clicked ?? 0;

    summary.totalRecipients += total;
    summary.sent += sent;
    summary.delivered += delivered;
    summary.failed += failed;
    summary.bounced += bounced;
    summary.complained += complained;
    summary.opened += opened;
    summary.clicked += clicked;

    const denom = delivered > 0 ? delivered : sent;
    return {
      _id: c._id,
      name: c.name,
      status: c.status,
      scheduledAt: c.scheduledAt,
      createdAt: c.createdAt,
      stats: { total, sent, delivered, failed, bounced, complained, opened, clicked },
      openRate: computeRate(opened, denom),
      clickRate: computeRate(clicked, denom),
    };
  });

  const overallDenom = summary.delivered > 0 ? summary.delivered : summary.sent;
  summary.openRate = computeRate(summary.opened, overallDenom);
  summary.clickRate = computeRate(summary.clicked, overallDenom);

  res.json({
    success: true,
    data: {
      summary,
      campaigns: campaignRows,
    },
  });
});

router.get('/campaigns/:id', async (req: AuthenticatedRequest, res) => {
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

  const recipients = await CampaignRecipientModel.find({
    campaignId: campaign._id,
    workspaceId: req.workspaceId,
  })
    .select(
      'email status attempts sentAt deliveredAt openedAt openCount clickedAt clickCount lastError resendMessageId',
    )
    .sort({ updatedAt: -1 })
    .limit(200)
    .lean();

  res.json({
    success: true,
    data: {
      campaign,
      recipients,
    },
  });
});

export const analyticsRouter = router;
