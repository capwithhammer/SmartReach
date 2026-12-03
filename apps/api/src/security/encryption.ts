import crypto from 'crypto';
import { env, parseEncryptionKeyring } from '../config/env';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH_BYTES = 12;

export interface EncryptedPayload {
  ciphertext: string;
  keyVersion: string;
}

export function encryptSecret(
  plaintext: string,
  options?: { keyVersion?: string; keyring?: Record<string, Buffer> },
): EncryptedPayload {
  const keyring = options?.keyring ?? parseEncryptionKeyring(env.ENCRYPTION_KEYS);
  const keyVersion = options?.keyVersion ?? env.ACTIVE_ENCRYPTION_KEY_VERSION;
  const key = keyring[keyVersion];

  if (!key) {
    throw new Error(`Encryption key version "${keyVersion}" is not configured.`);
  }

  const iv = crypto.randomBytes(IV_LENGTH_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    keyVersion,
    ciphertext: `${keyVersion}:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`,
  };
}

export function decryptSecret(
  encoded: string,
  options?: { keyring?: Record<string, Buffer> },
): string {
  const parts = encoded.split(':');
  if (parts.length !== 4) {
    throw new Error('Invalid encrypted secret format.');
  }

  const [keyVersion, ivHex, authTagHex, encryptedHex] = parts as [string, string, string, string];
  const keyring = options?.keyring ?? parseEncryptionKeyring(env.ENCRYPTION_KEYS);
  const key = keyring[keyVersion];

  if (!key) {
    throw new Error(`Decryption key version "${keyVersion}" is not available in keyring.`);
  }

  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(authTagHex, 'hex');
  const encrypted = Buffer.from(encryptedHex, 'hex');

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return decrypted.toString('utf8');
}
