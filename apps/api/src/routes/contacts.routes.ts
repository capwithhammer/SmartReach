import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth';
import { ContactModel, type IContact } from '../models';
import { parseCsvRecords } from '../utils/csv';

const router = Router();
router.use(requireAuth);

const emailSchema = z.string().trim().toLowerCase().email('Invalid email address');

const createContactSchema = z.object({
  email: emailSchema,
  firstName: z.string().trim().max(100).optional(),
  lastName: z.string().trim().max(100).optional(),
  tags: z.array(z.string().trim().min(1).max(50)).max(25).optional(),
  customFields: z.record(z.string().max(500)).optional(),
});

const updateContactSchema = createContactSchema
  .partial()
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'At least one field must be provided for update',
  });

const importContactsSchema = z.object({
  csv: z.string().min(1, 'CSV content is required').max(2_000_000, 'CSV exceeds 2MB limit'),
  mode: z.enum(['skip', 'upsert']).default('skip'),
});

function normalizeTags(tags?: string[]): string[] {
  if (!tags) return [];
  const unique = new Set(tags.map((t) => t.trim().toLowerCase()).filter(Boolean));
  return Array.from(unique);
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isMongoDuplicateError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code: number }).code === 11000
  );
}

router.get('/', async (req: AuthenticatedRequest, res) => {
  const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);
  const limit = Math.min(
    100,
    Math.max(1, Number.parseInt(String(req.query.limit ?? '20'), 10) || 20),
  );
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const tag = typeof req.query.tag === 'string' ? req.query.tag.trim().toLowerCase() : '';

  const filter: Record<string, unknown> = { workspaceId: req.workspaceId };

  if (tag) {
    filter.tags = tag;
  }

  if (q) {
    const regex = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ email: regex }, { firstName: regex }, { lastName: regex }];
  }

  const [contacts, total] = await Promise.all([
    ContactModel.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    ContactModel.countDocuments(filter),
  ]);

  res.json({
    success: true,
    data: contacts,
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  });
});

router.get('/tags', async (req: AuthenticatedRequest, res) => {
  const tags = await ContactModel.distinct('tags', { workspaceId: req.workspaceId });
  res.json({
    success: true,
    data: tags.sort(),
  });
});

router.post('/', async (req: AuthenticatedRequest, res) => {
  const parsed = createContactSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid contact payload',
        details: parsed.error.flatten().fieldErrors,
      },
    });
    return;
  }

  try {
    const contact = await ContactModel.create({
      workspaceId: req.workspaceId,
      email: parsed.data.email,
      firstName: parsed.data.firstName || undefined,
      lastName: parsed.data.lastName || undefined,
      tags: normalizeTags(parsed.data.tags),
      customFields: parsed.data.customFields ?? {},
    });

    res.status(201).json({ success: true, data: contact });
  } catch (err) {
    if (isMongoDuplicateError(err)) {
      res.status(409).json({
        success: false,
        error: {
          code: 'DUPLICATE_CONTACT',
          message: 'A contact with this email already exists in this workspace',
        },
      });
      return;
    }
    throw err;
  }
});

router.post('/import', async (req: AuthenticatedRequest, res) => {
  const parsed = importContactsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid import payload',
        details: parsed.error.flatten().fieldErrors,
      },
    });
    return;
  }

  let headers: string[];
  let rows: ReturnType<typeof parseCsvRecords>['rows'];
  try {
    ({ headers, rows } = parseCsvRecords(parsed.data.csv));
  } catch (err) {
    res.status(400).json({
      success: false,
      error: {
        code: 'INVALID_CSV',
        message: err instanceof Error ? err.message : 'Unable to parse CSV',
      },
    });
    return;
  }

  if (!headers.includes('email')) {
    res.status(400).json({
      success: false,
      error: { code: 'MISSING_EMAIL_HEADER', message: 'CSV must contain an "email" column' },
    });
    return;
  }

  const invalidRows: Array<{ row: number; email: string; reason: string }> = [];
  const dedupedByEmail = new Map<
    string,
    {
      email: string;
      firstName?: string;
      lastName?: string;
      tags: string[];
      customFields: Record<string, string>;
    }
  >();

  let intraCsvDuplicates = 0;
  const standardHeaders = new Set([
    'email',
    'firstname',
    'first_name',
    'lastname',
    'last_name',
    'tags',
  ]);

  for (const row of rows) {
    const rawEmail = row.data.email ?? '';
    const emailResult = emailSchema.safeParse(rawEmail);
    if (!emailResult.success) {
      invalidRows.push({ row: row.rowNumber, email: rawEmail, reason: 'Invalid email format' });
      continue;
    }

    const email = emailResult.data;
    if (dedupedByEmail.has(email)) {
      intraCsvDuplicates += 1;
      if (parsed.data.mode === 'skip') {
        continue;
      }
    }

    const firstName = row.data.firstname || row.data.first_name || undefined;
    const lastName = row.data.lastname || row.data.last_name || undefined;
    const rawTags = row.data.tags ? row.data.tags.split(/[;|]/).map((t) => t.trim()) : [];
    const customFields: Record<string, string> = {};

    for (const [key, val] of Object.entries(row.data)) {
      if (!standardHeaders.has(key) && val !== '') {
        customFields[key] = val;
      }
    }

    dedupedByEmail.set(email, {
      email,
      firstName,
      lastName,
      tags: normalizeTags(rawTags),
      customFields,
    });
  }

  const candidates = Array.from(dedupedByEmail.values());
  const existingDocs = await ContactModel.find({
    workspaceId: req.workspaceId,
    email: { $in: candidates.map((c) => c.email) },
  })
    .select('email')
    .lean();

  const existingEmails = new Set(existingDocs.map((d: Pick<IContact, 'email'>) => d.email));

  let created = 0;
  let updated = 0;
  let skippedDuplicates = intraCsvDuplicates;

  if (parsed.data.mode === 'skip') {
    const toInsert = candidates.filter((c) => {
      if (existingEmails.has(c.email)) {
        skippedDuplicates += 1;
        return false;
      }
      return true;
    });

    if (toInsert.length > 0) {
      await ContactModel.insertMany(
        toInsert.map((c) => ({ ...c, workspaceId: req.workspaceId })),
        { ordered: false },
      );
      created = toInsert.length;
    }
  } else if (candidates.length > 0) {
    const workspaceObjectId = new Types.ObjectId(req.workspaceId);
    const ops = candidates.map((c) => ({
      updateOne: {
        filter: { workspaceId: workspaceObjectId, email: c.email },
        update: {
          $set: {
            ...(c.firstName !== undefined ? { firstName: c.firstName } : {}),
            ...(c.lastName !== undefined ? { lastName: c.lastName } : {}),
            ...(c.tags.length > 0 ? { tags: c.tags } : {}),
            ...(Object.keys(c.customFields).length > 0 ? { customFields: c.customFields } : {}),
          },
          $setOnInsert: {
            workspaceId: workspaceObjectId,
            email: c.email,
          },
        },
        upsert: true,
      },
    }));

    const result = await ContactModel.bulkWrite(ops, { ordered: false });
    created = result.upsertedCount;
    updated = result.matchedCount;
  }

  res.status(200).json({
    success: true,
    data: {
      totalRows: rows.length,
      created,
      updated,
      skippedDuplicates,
      invalidCount: invalidRows.length,
      invalidRows: invalidRows.slice(0, 50),
    },
  });
});

router.patch('/:id', async (req: AuthenticatedRequest, res) => {
  if (!Types.ObjectId.isValid(String(req.params.id))) {
    res.status(400).json({
      success: false,
      error: { code: 'INVALID_ID', message: 'Invalid contact ID' },
    });
    return;
  }

  const parsed = updateContactSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid contact update payload',
        details: parsed.error.flatten().fieldErrors,
      },
    });
    return;
  }

  const updateFields: Record<string, unknown> = { ...parsed.data };
  if (parsed.data.tags !== undefined) {
    updateFields.tags = normalizeTags(parsed.data.tags);
  }

  try {
    const updated = await ContactModel.findOneAndUpdate(
      { _id: req.params.id, workspaceId: req.workspaceId },
      { $set: updateFields },
      { new: true, runValidators: true },
    ).lean();

    if (!updated) {
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Contact not found' },
      });
      return;
    }

    res.json({ success: true, data: updated });
  } catch (err) {
    if (isMongoDuplicateError(err)) {
      res.status(409).json({
        success: false,
        error: {
          code: 'DUPLICATE_CONTACT',
          message: 'A contact with this email already exists in this workspace',
        },
      });
      return;
    }
    throw err;
  }
});

router.delete('/:id', async (req: AuthenticatedRequest, res) => {
  if (!Types.ObjectId.isValid(String(req.params.id))) {
    res.status(400).json({
      success: false,
      error: { code: 'INVALID_ID', message: 'Invalid contact ID' },
    });
    return;
  }

  const deleted = await ContactModel.findOneAndDelete({
    _id: req.params.id,
    workspaceId: req.workspaceId,
  }).lean();

  if (!deleted) {
    res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'Contact not found' },
    });
    return;
  }

  res.json({ success: true, data: { id: String(deleted._id) } });
});

export const contactsRouter = router;
