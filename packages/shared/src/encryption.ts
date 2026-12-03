import crypto from 'crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH_BYTES = 12;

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

export function encryptWithKeyring(
  plaintext: string,
  keyVersion: string,
  keyring: Record<string, Buffer>,
): { ciphertext: string; keyVersion: string } {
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

export function decryptWithKeyring(encoded: string, keyring: Record<string, Buffer>): string {
  const parts = encoded.split(':');
  if (parts.length !== 4) {
    throw new Error('Invalid encrypted secret format.');
  }

  const [keyVersion, ivHex, authTagHex, encryptedHex] = parts as [string, string, string, string];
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
