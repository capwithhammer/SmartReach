import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth';
import { ReplyModel } from '../models';

const router = Router();
router.use(requireAuth);

const readStatusSchema = z.object({
  isRead: z.boolean(),
});

router.get('/', async (req: AuthenticatedRequest, res) => {
  const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);
  const limit = Math.min(
    50,
    Math.max(1, Number.parseInt(String(req.query.limit ?? '20'), 10) || 20),
  );
  const unreadOnly = req.query.unreadOnly === 'true';

  const filter: Record<string, unknown> = { workspaceId: req.workspaceId };
  if (unreadOnly) {
    filter.isRead = false;
  }

  const [replies, total, unreadCount] = await Promise.all([
    ReplyModel.find(filter)
      .populate('contactId', 'email firstName lastName')
      .populate('campaignId', 'name')
      .sort({ receivedAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    ReplyModel.countDocuments(filter),
    ReplyModel.countDocuments({ workspaceId: req.workspaceId, isRead: false }),
  ]);

  res.json({
    success: true,
    data: replies,
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      unreadCount,
    },
  });
});

router.patch('/:id/read', async (req: AuthenticatedRequest, res) => {
  if (!Types.ObjectId.isValid(String(req.params.id))) {
    res.status(400).json({
      success: false,
      error: { code: 'INVALID_ID', message: 'Invalid reply ID' },
    });
    return;
  }

  const parsed = readStatusSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid read status payload',
        details: parsed.error.flatten().fieldErrors,
      },
    });
    return;
  }

  const updated = await ReplyModel.findOneAndUpdate(
    { _id: req.params.id, workspaceId: req.workspaceId },
    { $set: { isRead: parsed.data.isRead } },
    { new: true },
  ).lean();

  if (!updated) {
    res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'Reply not found' },
    });
    return;
  }

  res.json({ success: true, data: updated });
});

export const repliesRouter = router;
