import { Queue } from 'bullmq';
import Redis from 'ioredis';
import {
  QUEUE_NAMES,
  type CampaignScheduleJobData,
  type EmailSendJobData,
} from '@smartreach/shared';
import { env } from '../config/env';

export const EMAIL_SEND_JOB_OPTIONS = {
  attempts: 3,
  backoff: {
    type: 'exponential' as const,
    delay: 5000,
  },
};

let queueConnection: Redis | null = null;
let emailSendQueue: Queue<EmailSendJobData> | null = null;
let campaignSchedulerQueue: Queue<CampaignScheduleJobData> | null = null;

function getQueueConnection(): Redis {
  if (!queueConnection) {
    queueConnection = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: null,
      enableReadyCheck: true,
      retryStrategy: (times) => Math.min(times * 500, 5000),
    });

    queueConnection.on('error', (err) => {
      console.error('[api:queue] Redis error:', err.message);
    });
  }
  return queueConnection;
}

export function getEmailSendQueue(): Queue<EmailSendJobData> {
  if (!emailSendQueue) {
    emailSendQueue = new Queue<EmailSendJobData>(QUEUE_NAMES.EMAIL_SEND, {
      connection: getQueueConnection(),
    });
  }
  return emailSendQueue;
}

export function getCampaignSchedulerQueue(): Queue<CampaignScheduleJobData> {
  if (!campaignSchedulerQueue) {
    campaignSchedulerQueue = new Queue<CampaignScheduleJobData>(QUEUE_NAMES.CAMPAIGN_SCHEDULER, {
      connection: getQueueConnection(),
    });
  }
  return campaignSchedulerQueue;
}

export async function closeEmailSendQueue(): Promise<void> {
  if (emailSendQueue) {
    await emailSendQueue.close().catch(() => undefined);
    emailSendQueue = null;
  }
  if (campaignSchedulerQueue) {
    await campaignSchedulerQueue.close().catch(() => undefined);
    campaignSchedulerQueue = null;
  }
  if (queueConnection) {
    await queueConnection.quit().catch(() => undefined);
    queueConnection = null;
  }
}
