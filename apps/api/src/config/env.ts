import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { z } from 'zod';

const rootEnvPath = path.resolve(__dirname, '../../../../.env');
const localEnvPath = path.resolve(process.cwd(), '.env');

if (fs.existsSync(rootEnvPath)) {
  dotenv.config({ path: rootEnvPath });
} else if (fs.existsSync(localEnvPath)) {
  dotenv.config({ path: localEnvPath });
}

const DEV_FALLBACK_ACCESS_SECRET = 'dev-only-jwt-access-secret-change-in-prod';
const DEV_FALLBACK_REFRESH_SECRET = 'dev-only-jwt-refresh-secret-change-in-prod';
const DEV_FALLBACK_UNSUBSCRIBE_SECRET = 'dev-only-unsubscribe-secret-change-in-prod';
const DEV_FALLBACK_ENCRYPTION_KEYS =
  'v1:0000000000000000000000000000000000000000000000000000000000000000';

export function parseEncryptionKeyring(raw: string): Record<string, Buffer> {
  const keyring: Record<string, Buffer> = {};
  const entries = raw
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);

  for (const entry of entries) {
    const [version, hexKey] = entry.split(':');
    if (!version || !hexKey || !/^[a-fA-F0-9]{64}$/.test(hexKey)) {
      throw new Error(
        `Invalid ENCRYPTION_KEYS entry "${entry}". Expected "<version>:<64-hex-chars>".`,
      );
    }
    keyring[version] = Buffer.from(hexKey, 'hex');
  }

  if (Object.keys(keyring).length === 0) {
    throw new Error('ENCRYPTION_KEYS must contain at least one valid versioned 256-bit key.');
  }

  return keyring;
}

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(4000),
    CORS_ORIGIN: z.string().default('http://localhost:5173'),
    MONGODB_URI: z.string().min(1).default('mongodb://127.0.0.1:27017/smartreach'),
    REDIS_URL: z.string().min(1).default('redis://127.0.0.1:6379'),
    JWT_ACCESS_SECRET: z.string().min(16).default(DEV_FALLBACK_ACCESS_SECRET),
    JWT_REFRESH_SECRET: z.string().min(16).default(DEV_FALLBACK_REFRESH_SECRET),
    UNSUBSCRIBE_SECRET: z.string().min(16).default(DEV_FALLBACK_UNSUBSCRIBE_SECRET),
    ACTIVE_ENCRYPTION_KEY_VERSION: z.string().min(1).default('v1'),
    ENCRYPTION_KEYS: z.string().min(1).default(DEV_FALLBACK_ENCRYPTION_KEYS),
    EMAIL_PROVIDER: z.enum(['mock', 'resend']).default('mock'),
    RESEND_API_KEY: z.string().optional(),
    RESEND_DEFAULT_FROM: z.string().optional(),
    RESEND_WEBHOOK_SECRET: z.string().optional(),
  })
  .superRefine((val, ctx) => {
    try {
      const keyring = parseEncryptionKeyring(val.ENCRYPTION_KEYS);
      if (!keyring[val.ACTIVE_ENCRYPTION_KEY_VERSION]) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['ACTIVE_ENCRYPTION_KEY_VERSION'],
          message: `Version "${val.ACTIVE_ENCRYPTION_KEY_VERSION}" not found in ENCRYPTION_KEYS`,
        });
      }
    } catch (err) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['ENCRYPTION_KEYS'],
        message: err instanceof Error ? err.message : 'Invalid ENCRYPTION_KEYS',
      });
    }

    if (val.NODE_ENV === 'production') {
      if (val.JWT_ACCESS_SECRET === DEV_FALLBACK_ACCESS_SECRET) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['JWT_ACCESS_SECRET'],
          message: 'JWT_ACCESS_SECRET must be set in production',
        });
      }
      if (val.JWT_REFRESH_SECRET === DEV_FALLBACK_REFRESH_SECRET) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['JWT_REFRESH_SECRET'],
          message: 'JWT_REFRESH_SECRET must be set in production',
        });
      }
      if (val.ENCRYPTION_KEYS === DEV_FALLBACK_ENCRYPTION_KEYS) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['ENCRYPTION_KEYS'],
          message: 'ENCRYPTION_KEYS must be set to a secure key in production',
        });
      }
    }
  });

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('[api] Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
