import Redis from 'ioredis';
import mongoose from 'mongoose';
import { createApp } from './app';
import { env } from './config/env';
import { closeEmailSendQueue } from './queues/emailQueue';

async function bootstrap(): Promise<void> {
  const redis = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: 2,
    enableReadyCheck: true,
    retryStrategy: (times) => Math.min(times * 500, 5000),
  });

  redis.on('connect', () => {
    console.log('[api] Connected to Redis');
  });

  redis.on('error', (err) => {
    console.error('[api] Redis error:', err.message);
  });

  try {
    await mongoose.connect(env.MONGODB_URI, {
      serverSelectionTimeoutMS: 5000,
    });
    console.log('[api] Connected to MongoDB');
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[api] MongoDB initial connection failed:', message);
  }

  const app = createApp(redis);
  const server = app.listen(env.PORT, () => {
    console.log(`[api] Server listening on http://localhost:${env.PORT}`);
  });

  const shutdown = async (signal: string) => {
    console.log(`[api] Received ${signal}, shutting down gracefully...`);
    server.close(async () => {
      await closeEmailSendQueue();
      await mongoose.disconnect().catch(() => undefined);
      await redis.quit().catch(() => undefined);
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

void bootstrap();
