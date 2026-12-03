import { Router } from 'express';
import { SuppressionModel } from '../models';
import { verifyUnsubscribeToken } from '../security';

const router = Router();

async function handleUnsubscribe(tokenRaw: unknown) {
  if (typeof tokenRaw !== 'string' || !tokenRaw.trim()) {
    return { ok: false as const, status: 400, message: 'Missing unsubscribe token' };
  }

  try {
    const payload = verifyUnsubscribeToken(tokenRaw.trim());
    await SuppressionModel.updateOne(
      { workspaceId: payload.wid, email: payload.email.toLowerCase() },
      {
        $setOnInsert: {
          workspaceId: payload.wid,
          email: payload.email.toLowerCase(),
          reason: 'unsubscribed',
          ...(payload.cid ? { sourceCampaignId: payload.cid } : {}),
        },
      },
      { upsert: true },
    );
    return { ok: true as const, email: payload.email };
  } catch {
    return { ok: false as const, status: 400, message: 'Invalid unsubscribe token' };
  }
}

router.get('/unsubscribe', async (req, res) => {
  const result = await handleUnsubscribe(req.query.token);
  if (!result.ok) {
    res.status(result.status).json({
      success: false,
      error: { code: 'INVALID_UNSUBSCRIBE_TOKEN', message: result.message },
    });
    return;
  }
  res.json({ success: true, data: { unsubscribed: true, email: result.email } });
});

router.post('/unsubscribe', async (req, res) => {
  const token = req.query.token ?? req.body?.token;
  const result = await handleUnsubscribe(token);
  if (!result.ok) {
    res.status(result.status).json({
      success: false,
      error: { code: 'INVALID_UNSUBSCRIBE_TOKEN', message: result.message },
    });
    return;
  }
  res.json({ success: true, data: { unsubscribed: true, email: result.email } });
});

export const publicRouter = router;
