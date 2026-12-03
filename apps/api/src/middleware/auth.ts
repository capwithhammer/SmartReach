import type { NextFunction, Request, Response } from 'express';
import { WorkspaceModel } from '../models';
import { verifyAccessToken } from '../security';

export interface AuthenticatedRequest extends Request {
  userId?: string;
  workspaceId?: string;
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({
      success: false,
      error: { code: 'UNAUTHORIZED', message: 'Missing or invalid authorization header' },
    });
    return;
  }

  const token = header.slice('Bearer '.length).trim();
  try {
    const payload = verifyAccessToken(token);
    const workspace = await WorkspaceModel.findOne({
      _id: payload.wid,
      ownerId: payload.sub,
    })
      .select('_id')
      .lean();

    if (!workspace) {
      res.status(403).json({
        success: false,
        error: { code: 'FORBIDDEN', message: 'Workspace access denied' },
      });
      return;
    }

    req.userId = payload.sub;
    req.workspaceId = String(workspace._id);
    next();
  } catch {
    res.status(401).json({
      success: false,
      error: { code: 'UNAUTHORIZED', message: 'Invalid or expired access token' },
    });
  }
}
