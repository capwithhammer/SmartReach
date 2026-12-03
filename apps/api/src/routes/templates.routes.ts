import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth';
import { TemplateModel } from '../models';
import { renderTemplateString } from '../utils/personalization';

const router = Router();
router.use(requireAuth);

const createTemplateSchema = z.object({
  name: z.string().trim().min(1, 'Template name is required').max(120),
  subject: z.string().trim().min(1, 'Subject is required').max(300),
  htmlBody: z.string().trim().min(1, 'HTML body is required').max(200_000),
  textBody: z.string().trim().max(200_000).optional(),
});

const updateTemplateSchema = createTemplateSchema
  .partial()
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'At least one field must be provided for update',
  });

const previewTemplateSchema = z.object({
  subject: z.string().default(''),
  htmlBody: z.string().default(''),
  textBody: z.string().optional(),
  contact: z
    .object({
      email: z.string().default('alex@example.com'),
      firstName: z.string().optional(),
      lastName: z.string().optional(),
      customFields: z.record(z.string()).optional(),
    })
    .default({ email: 'alex@example.com', firstName: 'Alex', lastName: 'Rivera' }),
});

router.get('/', async (req: AuthenticatedRequest, res) => {
  const templates = await TemplateModel.find({ workspaceId: req.workspaceId })
    .sort({ createdAt: -1 })
    .lean();

  res.json({ success: true, data: templates });
});

router.post('/preview', (req: AuthenticatedRequest, res) => {
  const parsed = previewTemplateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid preview payload',
        details: parsed.error.flatten().fieldErrors,
      },
    });
    return;
  }

  const { subject, htmlBody, textBody, contact } = parsed.data;
  res.json({
    success: true,
    data: {
      subject: renderTemplateString(subject, contact, { escapeHtmlValues: false }),
      htmlBody: renderTemplateString(htmlBody, contact, { escapeHtmlValues: true }),
      textBody: textBody
        ? renderTemplateString(textBody, contact, { escapeHtmlValues: false })
        : undefined,
    },
  });
});

router.get('/:id', async (req: AuthenticatedRequest, res) => {
  if (!Types.ObjectId.isValid(String(req.params.id))) {
    res.status(400).json({
      success: false,
      error: { code: 'INVALID_ID', message: 'Invalid template ID' },
    });
    return;
  }

  const template = await TemplateModel.findOne({
    _id: req.params.id,
    workspaceId: req.workspaceId,
  }).lean();

  if (!template) {
    res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'Template not found' },
    });
    return;
  }

  res.json({ success: true, data: template });
});

router.post('/', async (req: AuthenticatedRequest, res) => {
  const parsed = createTemplateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid template payload',
        details: parsed.error.flatten().fieldErrors,
      },
    });
    return;
  }

  const template = await TemplateModel.create({
    workspaceId: req.workspaceId,
    ...parsed.data,
  });

  res.status(201).json({ success: true, data: template });
});

router.patch('/:id', async (req: AuthenticatedRequest, res) => {
  if (!Types.ObjectId.isValid(String(req.params.id))) {
    res.status(400).json({
      success: false,
      error: { code: 'INVALID_ID', message: 'Invalid template ID' },
    });
    return;
  }

  const parsed = updateTemplateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid template update payload',
        details: parsed.error.flatten().fieldErrors,
      },
    });
    return;
  }

  const updated = await TemplateModel.findOneAndUpdate(
    { _id: req.params.id, workspaceId: req.workspaceId },
    { $set: parsed.data },
    { new: true, runValidators: true },
  ).lean();

  if (!updated) {
    res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'Template not found' },
    });
    return;
  }

  res.json({ success: true, data: updated });
});

router.delete('/:id', async (req: AuthenticatedRequest, res) => {
  if (!Types.ObjectId.isValid(String(req.params.id))) {
    res.status(400).json({
      success: false,
      error: { code: 'INVALID_ID', message: 'Invalid template ID' },
    });
    return;
  }

  const deleted = await TemplateModel.findOneAndDelete({
    _id: req.params.id,
    workspaceId: req.workspaceId,
  }).lean();

  if (!deleted) {
    res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'Template not found' },
    });
    return;
  }

  res.json({ success: true, data: { id: String(deleted._id) } });
});

export const templatesRouter = router;
