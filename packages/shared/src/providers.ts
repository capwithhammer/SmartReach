import crypto from 'crypto';
import { Resend } from 'resend';
import { decryptWithKeyring, parseEncryptionKeyring } from './encryption';

export interface SendEmailInput {
  from: string;
  to: string;
  replyTo?: string;
  subject: string;
  html: string;
  text?: string;
  idempotencyKey?: string;
  tags?: Array<{ name: string; value: string }>;
}

export interface SendEmailResult {
  messageId: string;
  provider: 'resend' | 'mock';
}

export class EmailProviderError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number = 500,
    public readonly retryable: boolean = false,
  ) {
    super(message);
    this.name = 'EmailProviderError';
  }
}

export interface EmailProvider {
  sendEmail(input: SendEmailInput): Promise<SendEmailResult>;
}

export class MockEmailProvider implements EmailProvider {
  async sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
    const messageId = `mock_${crypto.randomBytes(12).toString('hex')}`;
    console.log(
      `[email:mock] Simulated send to=${input.to} from="${input.from}" subject="${input.subject}" messageId=${messageId}`,
    );
    return {
      messageId,
      provider: 'mock',
    };
  }
}

export class ResendEmailProvider implements EmailProvider {
  private readonly client: Resend;

  constructor(apiKey: string) {
    if (!apiKey || !apiKey.trim()) {
      throw new EmailProviderError('MISSING_API_KEY', 'Resend API key is required.', 400, false);
    }
    this.client = new Resend(apiKey.trim());
  }

  async sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
    const payload = {
      from: input.from,
      to: [input.to],
      subject: input.subject,
      html: input.html,
      ...(input.replyTo ? { replyTo: input.replyTo } : {}),
      ...(input.text ? { text: input.text } : {}),
      ...(input.tags && input.tags.length > 0 ? { tags: input.tags } : {}),
    };

    const options = input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : undefined;
    const { data, error } = await this.client.emails.send(payload, options);

    if (error) {
      const statusCode =
        'statusCode' in error && typeof error.statusCode === 'number' ? error.statusCode : 500;
      const retryable = statusCode === 429 || statusCode >= 500;
      throw new EmailProviderError(
        error.name || 'RESEND_ERROR',
        error.message || 'Failed to send email via Resend',
        statusCode,
        retryable,
      );
    }

    if (!data?.id) {
      throw new EmailProviderError(
        'RESEND_EMPTY_RESPONSE',
        'Resend did not return a message ID',
        502,
        true,
      );
    }

    return {
      messageId: data.id,
      provider: 'resend',
    };
  }
}

export function createEmailProviderFromConfig(config: {
  provider: 'mock' | 'resend';
  resendApiKey?: string;
  workspaceEncryptedApiKey?: string;
  encryptionKeys?: string;
}): EmailProvider {
  if (config.provider === 'mock') {
    return new MockEmailProvider();
  }

  let apiKey = config.resendApiKey;
  if (config.workspaceEncryptedApiKey && config.encryptionKeys) {
    const keyring = parseEncryptionKeyring(config.encryptionKeys);
    apiKey = decryptWithKeyring(config.workspaceEncryptedApiKey, keyring);
  }

  if (!apiKey) {
    throw new EmailProviderError(
      'RESEND_NOT_CONFIGURED',
      'Resend API key is not configured. Set RESEND_API_KEY or configure workspace credentials.',
      400,
      false,
    );
  }

  return new ResendEmailProvider(apiKey);
}
