import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth';
import { SuppressionModel } from '../models';

const router = Router();
router.use(requireAuth);

const addSuppressionSchema = z.object({
  email: z.string().trim().toLowerCase().email('Invalid email address'),
});

router.get('/', async (req: AuthenticatedRequest, res) => {
  const items = await SuppressionModel.find({ workspaceId: req.workspaceId })
    .sort({ createdAt: -1 })
    .limit(200)
    .lean();

  res.json({ success: true, data: items });
});

router.post('/', async (req: AuthenticatedRequest, res) => {
  const parsed = addSuppressionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid suppression payload',
        details: parsed.error.flatten().fieldErrors,
      },
    });
    return;
  }

  const doc = await SuppressionModel.findOneAndUpdate(
    { workspaceId: req.workspaceId, email: parsed.data.email },
    {
      $setOnInsert: {
        workspaceId: req.workspaceId,
        email: parsed.data.email,
        reason: 'manual',
      },
    },
    { upsert: true, new: true },
  ).lean();

  res.status(201).json({ success: true, data: doc });
});

router.delete('/:id', async (req: AuthenticatedRequest, res) => {
  if (!Types.ObjectId.isValid(String(req.params.id))) {
    res.status(400).json({
      success: false,
      error: { code: 'INVALID_ID', message: 'Invalid suppression ID' },
    });
    return;
  }

  const deleted = await SuppressionModel.findOneAndDelete({
    _id: req.params.id,
    workspaceId: req.workspaceId,
  }).lean();

  if (!deleted) {
    res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'Suppression record not found' },
    });
    return;
  }

  res.json({ success: true, data: { id: String(deleted._id) } });
});

export const suppressionsRouter = router;
