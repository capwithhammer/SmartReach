import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth';
import { RefreshTokenModel, UserModel, WorkspaceModel } from '../models';
import {
  generateRandomToken,
  hashPassword,
  hashToken,
  signAccessToken,
  signRefreshToken,
  verifyPassword,
  verifyRefreshToken,
} from '../security';

const router = Router();

const registerSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(100),
  email: z.string().trim().toLowerCase().email('Invalid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  workspaceName: z.string().trim().min(1).max(100).optional(),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Invalid email address'),
  password: z.string().min(1, 'Password is required'),
});

const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000;

async function issueTokenPair(userId: string, workspaceId: string) {
  const accessToken = signAccessToken({ sub: userId, wid: workspaceId });
  const refreshToken = signRefreshToken({ sub: userId, jti: generateRandomToken(16) });
  await RefreshTokenModel.create({
    userId,
    tokenHash: hashToken(refreshToken),
    expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
  });
  return { accessToken, refreshToken };
}

router.post('/register', async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid registration data',
        details: parsed.error.flatten().fieldErrors,
      },
    });
    return;
  }

  const { name, email, password, workspaceName } = parsed.data;

  const existing = await UserModel.findOne({ email }).select('_id').lean();
  if (existing) {
    res.status(409).json({
      success: false,
      error: { code: 'EMAIL_EXISTS', message: 'An account with this email already exists' },
    });
    return;
  }

  const passwordHash = await hashPassword(password);
  const user = await UserModel.create({ name, email, passwordHash });
  const workspace = await WorkspaceModel.create({
    ownerId: user._id,
    name: workspaceName ?? `${name}'s Workspace`,
  });

  const tokens = await issueTokenPair(String(user._id), String(workspace._id));

  res.status(201).json({
    success: true,
    data: {
      ...tokens,
      user: { id: String(user._id), name: user.name, email: user.email },
      workspace: { id: String(workspace._id), name: workspace.name },
    },
  });
});

router.post('/login', async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid login credentials',
        details: parsed.error.flatten().fieldErrors,
      },
    });
    return;
  }

  const { email, password } = parsed.data;
  const user = await UserModel.findOne({ email });
  if (!user || !(await verifyPassword(password, user.passwordHash))) {
    res.status(401).json({
      success: false,
      error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' },
    });
    return;
  }

  const workspace = await WorkspaceModel.findOne({ ownerId: user._id }).lean();
  if (!workspace) {
    res.status(403).json({
      success: false,
      error: { code: 'WORKSPACE_NOT_FOUND', message: 'No workspace associated with account' },
    });
    return;
  }

  const tokens = await issueTokenPair(String(user._id), String(workspace._id));

  res.json({
    success: true,
    data: {
      ...tokens,
      user: { id: String(user._id), name: user.name, email: user.email },
      workspace: { id: String(workspace._id), name: workspace.name },
    },
  });
});

const refreshSchema = z.object({
  refreshToken: z.string().min(1, 'Refresh token is required'),
});

router.post('/refresh', async (req, res) => {
  const parsed = refreshSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: { code: 'VALIDATION_ERROR', message: 'Refresh token is required' },
    });
    return;
  }

  try {
    const payload = verifyRefreshToken(parsed.data.refreshToken);
    const tokenHash = hashToken(parsed.data.refreshToken);
    const existing = await RefreshTokenModel.findOneAndUpdate(
      {
        tokenHash,
        userId: payload.sub,
        revokedAt: { $exists: false },
        expiresAt: { $gt: new Date() },
      },
      { $set: { revokedAt: new Date() } },
    ).lean();

    if (!existing) {
      res.status(401).json({
        success: false,
        error: { code: 'INVALID_REFRESH_TOKEN', message: 'Refresh token is invalid or revoked' },
      });
      return;
    }

    const workspace = await WorkspaceModel.findOne({ ownerId: payload.sub }).select('_id').lean();
    if (!workspace) {
      res.status(403).json({
        success: false,
        error: { code: 'WORKSPACE_NOT_FOUND', message: 'No workspace associated with account' },
      });
      return;
    }

    const tokens = await issueTokenPair(payload.sub, String(workspace._id));
    res.json({ success: true, data: tokens });
  } catch {
    res.status(401).json({
      success: false,
      error: { code: 'INVALID_REFRESH_TOKEN', message: 'Invalid or expired refresh token' },
    });
  }
});

router.post('/logout', async (req, res) => {
  const rawToken = typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : '';
  if (rawToken) {
    await RefreshTokenModel.updateOne(
      { tokenHash: hashToken(rawToken), revokedAt: { $exists: false } },
      { $set: { revokedAt: new Date() } },
    );
  }
  res.json({ success: true, data: { loggedOut: true } });
});

router.get('/me', requireAuth, async (req: AuthenticatedRequest, res) => {
  const [user, workspace] = await Promise.all([
    UserModel.findById(req.userId).select('name email').lean(),
    WorkspaceModel.findById(req.workspaceId).select('name').lean(),
  ]);

  if (!user || !workspace) {
    res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'User or workspace not found' },
    });
    return;
  }

  res.json({
    success: true,
    data: {
      user: { id: String(user._id), name: user.name, email: user.email },
      workspace: { id: String(workspace._id), name: workspace.name },
    },
  });
});

export const authRouter = router;
