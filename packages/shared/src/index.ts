export const API_PREFIX = '/api/v1' as const;

export const QUEUE_NAMES = {
  CAMPAIGN_SCHEDULER: 'campaign-scheduler',
  EMAIL_SEND: 'email-send',
  WEBHOOK_PROCESS: 'webhook-process',
} as const;

export interface EmailSendJobData {
  campaignId: string;
  recipientId: string;
  workspaceId: string;
}

export interface CampaignScheduleJobData {
  campaignId: string;
  workspaceId: string;
}

export type ServiceStatus = 'up' | 'down';

export interface HealthCheckResult {
  status: 'ok' | 'degraded';
  timestamp: string;
  uptimeSeconds: number;
  services: {
    api: ServiceStatus;
    mongodb: ServiceStatus;
    redis: ServiceStatus;
  };
}

export { parseEncryptionKeyring, encryptWithKeyring, decryptWithKeyring } from './encryption';

export { renderTemplateString, type PersonalizationContact } from './personalization';

export {
  EmailProviderError,
  MockEmailProvider,
  ResendEmailProvider,
  createEmailProviderFromConfig,
  type EmailProvider,
  type SendEmailInput,
  type SendEmailResult,
} from './providers';

export {
  WorkspaceModel,
  ContactModel,
  CampaignModel,
  CampaignRecipientModel,
  SuppressionModel,
  CAMPAIGN_STATUSES,
  RECIPIENT_STATUSES,
  SUPPRESSION_REASONS,
  type IWorkspace,
  type IContact,
  type ICampaign,
  type ICampaignRecipient,
  type ISuppression,
  type CampaignStatus,
  type RecipientStatus,
  type SuppressionReason,
} from './models';
