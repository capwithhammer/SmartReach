import crypto from 'crypto';
import { env } from '../config/env';

export function generateRandomToken(byteLength = 32): string {
  return crypto.randomBytes(byteLength).toString('hex');
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export interface UnsubscribePayload {
  wid: string;
  email: string;
  cid?: string;
}

export function signUnsubscribeToken(payload: UnsubscribePayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', env.UNSUBSCRIBE_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyUnsubscribeToken(token: string): UnsubscribePayload {
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) {
    throw new Error('Invalid unsubscribe token format.');
  }
  const expected = crypto
    .createHmac('sha256', env.UNSUBSCRIBE_SECRET)
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    throw new Error('Invalid unsubscribe token signature.');
  }
  const parsed = JSON.parse(
    Buffer.from(encoded, 'base64url').toString('utf8'),
  ) as UnsubscribePayload;
  if (!parsed.wid || !parsed.email) {
    throw new Error('Incomplete unsubscribe payload.');
  }
  return parsed;
}
