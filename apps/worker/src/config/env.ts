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

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  MONGODB_URI: z.string().min(1).default('mongodb://127.0.0.1:27017/smartreach'),
  REDIS_URL: z.string().min(1).default('redis://127.0.0.1:6379'),
  EMAIL_PROVIDER: z.enum(['mock', 'resend']).default('mock'),
  RESEND_API_KEY: z.string().optional(),
  ENCRYPTION_KEYS: z
    .string()
    .default('v1:0000000000000000000000000000000000000000000000000000000000000000'),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('[worker] Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
