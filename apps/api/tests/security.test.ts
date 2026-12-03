import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe, it } from 'node:test';
import {
  decryptSecret,
  encryptSecret,
  generateRandomToken,
  hashPassword,
  hashToken,
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyPassword,
  verifyRefreshToken,
} from '../src/security';

describe('Security utilities', () => {
  it('hashes and verifies passwords with bcrypt', async () => {
    const hash = await hashPassword('StrongPass123!');
    assert.notEqual(hash, 'StrongPass123!');
    assert.equal(await verifyPassword('StrongPass123!', hash), true);
    assert.equal(await verifyPassword('WrongPass', hash), false);
  });

  it('encrypts and decrypts secrets using AES-256-GCM with versioned keyring', () => {
    const keyring = {
      v1: crypto.randomBytes(32),
      v2: crypto.randomBytes(32),
    };

    const encryptedV1 = encryptSecret('re_test_api_key_12345', { keyVersion: 'v1', keyring });
    assert.equal(encryptedV1.keyVersion, 'v1');
    assert.ok(encryptedV1.ciphertext.startsWith('v1:'));

    const decrypted = decryptSecret(encryptedV1.ciphertext, { keyring });
    assert.equal(decrypted, 're_test_api_key_12345');

    // Tampered ciphertext must fail authentication tag verification
    const parts = encryptedV1.ciphertext.split(':');
    parts[3] = '00'.repeat(parts[3]!.length / 2);
    assert.throws(() => decryptSecret(parts.join(':'), { keyring }));
  });

  it('signs and verifies access and refresh JWTs', () => {
    const access = signAccessToken({ sub: 'user-1', wid: 'ws-1' });
    const decodedAccess = verifyAccessToken(access);
    assert.deepEqual(decodedAccess, { sub: 'user-1', wid: 'ws-1' });

    const refresh = signRefreshToken({ sub: 'user-1', jti: 'tok-1' });
    const decodedRefresh = verifyRefreshToken(refresh);
    assert.deepEqual(decodedRefresh, { sub: 'user-1', jti: 'tok-1' });

    assert.throws(() => verifyAccessToken('invalid.jwt.token'));
    assert.throws(() => verifyRefreshToken(access));
  });

  it('generates unique random tokens and deterministic SHA-256 hashes', () => {
    const t1 = generateRandomToken();
    const t2 = generateRandomToken();
    assert.equal(t1.length, 64);
    assert.notEqual(t1, t2);
    assert.equal(hashToken(t1), hashToken(t1));
    assert.notEqual(hashToken(t1), hashToken(t2));
  });
});
