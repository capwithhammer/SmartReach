import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import type Redis from 'ioredis';
import mongoose from 'mongoose';
import { API_PREFIX, type HealthCheckResult } from '@smartreach/shared';
import { env } from './config/env';
import { analyticsRouter } from './routes/analytics.routes';
import { authRouter } from './routes/auth.routes';
import { campaignsRouter } from './routes/campaigns.routes';
import { contactsRouter } from './routes/contacts.routes';
import { publicRouter } from './routes/public.routes';
import { repliesRouter } from './routes/replies.routes';
import { suppressionsRouter } from './routes/suppressions.routes';
import { templatesRouter } from './routes/templates.routes';
import { webhooksRouter } from './routes/webhooks.routes';

export function createApp(redis?: Redis): express.Express {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: env.CORS_ORIGIN,
      credentials: true,
    }),
  );
  // Preserve raw body for Svix webhook signature verification before JSON parsing
  app.use(
    `${API_PREFIX}/webhooks`,
    express.raw({ type: 'application/json', limit: '1mb' }),
    webhooksRouter,
  );
  app.use(express.json({ limit: '3mb' }));

  const isTestEnv = env.NODE_ENV === 'test';
  const authRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => isTestEnv,
    message: {
      success: false,
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many authentication attempts, please try again later',
      },
    },
  });

  const apiRateLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 200,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => isTestEnv,
    message: {
      success: false,
      error: { code: 'RATE_LIMITED', message: 'Too many requests, please slow down' },
    },
  });

  app.get(`${API_PREFIX}/health`, async (_req, res) => {
    const mongoUp = mongoose.connection.readyState === 1;

    let redisUp = false;
    if (redis) {
      try {
        const pong = await Promise.race([
          redis.ping(),
          new Promise<string>((_, reject) =>
            setTimeout(() => reject(new Error('Redis ping timeout')), 1500),
          ),
        ]);
        redisUp = pong === 'PONG';
      } catch {
        redisUp = false;
      }
    }

    const allHealthy = mongoUp && redisUp;
    const payload: HealthCheckResult = {
      status: allHealthy ? 'ok' : 'degraded',
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
      services: {
        api: 'up',
        mongodb: mongoUp ? 'up' : 'down',
        redis: redisUp ? 'up' : 'down',
      },
    };

    res.status(allHealthy ? 200 : 503).json({
      success: allHealthy,
      data: payload,
    });
  });

  app.use(`${API_PREFIX}/auth/login`, authRateLimiter);
  app.use(`${API_PREFIX}/auth/register`, authRateLimiter);
  app.use(`${API_PREFIX}/auth`, authRouter);
  app.use(`${API_PREFIX}/contacts`, apiRateLimiter, contactsRouter);
  app.use(`${API_PREFIX}/templates`, apiRateLimiter, templatesRouter);
  app.use(`${API_PREFIX}/campaigns`, apiRateLimiter, campaignsRouter);
  app.use(`${API_PREFIX}/public`, apiRateLimiter, publicRouter);
  app.use(`${API_PREFIX}/suppressions`, apiRateLimiter, suppressionsRouter);
  app.use(`${API_PREFIX}/analytics`, apiRateLimiter, analyticsRouter);
  app.use(`${API_PREFIX}/replies`, apiRateLimiter, repliesRouter);

  app.use((_req, res) => {
    res.status(404).json({
      success: false,
      error: {
        code: 'NOT_FOUND',
        message: 'Route not found',
      },
    });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({
        success: false,
        error: { code: 'INVALID_JSON', message: 'Malformed JSON request body' },
      });
      return;
    }

    if (env.NODE_ENV !== 'production') {
      console.error('[api] Unhandled error:', err);
    }

    res.status(500).json({
      success: false,
      error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' },
    });
  });

  return app;
}
