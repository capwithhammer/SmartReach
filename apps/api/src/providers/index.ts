import {
  createEmailProviderFromConfig,
  EmailProviderError,
  MockEmailProvider,
  ResendEmailProvider,
  type EmailProvider,
  type SendEmailInput,
  type SendEmailResult,
} from '@smartreach/shared';
import { env } from '../config/env';

export {
  EmailProviderError,
  MockEmailProvider,
  ResendEmailProvider,
  type EmailProvider,
  type SendEmailInput,
  type SendEmailResult,
};

export function createEmailProvider(workspaceEncryptedApiKey?: string): EmailProvider {
  return createEmailProviderFromConfig({
    provider: env.EMAIL_PROVIDER,
    resendApiKey: env.RESEND_API_KEY,
    workspaceEncryptedApiKey,
    encryptionKeys: env.ENCRYPTION_KEYS,
  });
}
