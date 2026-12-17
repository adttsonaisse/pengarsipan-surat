import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto';

const AES_ALGORITHM = 'aes-256-gcm';
const IV_LENGTH_BYTES = 12;
const AUTH_TAG_LENGTH_BYTES = 16;
const HEX_KEY_REGEX = /^[0-9a-fA-F]{64}$/;
const HEX_IV_REGEX = /^[0-9a-fA-F]{24}$/;
const HEX_TAG_REGEX = /^[0-9a-fA-F]{32}$/;
const HEX_DATA_REGEX = /^[0-9a-fA-F]*$/;

function getEncryptionKey(): Buffer {
  const rawKey = process.env.ENCRYPTION_KEY?.trim() ?? '';
  if (!HEX_KEY_REGEX.test(rawKey)) {
    throw new Error(
      'ENCRYPTION_KEY must be a 64-character hexadecimal string (32 bytes)'
    );
  }
  return Buffer.from(rawKey, 'hex');
}

/**
 * Computes a deterministic SHA-256 hex digest for opaque session tokens.
 */
export function hashToken(raw: string): string {
  return createHash('sha256').update(raw, 'utf8').digest('hex');
}

/**
 * Generates a cryptographically secure 256-bit opaque session token as hex.
 */
export function generateSessionToken(): string {
  return randomBytes(32).toString('hex');
}

/**
 * Encrypts sensitive secrets (e.g., OAuth tokens) using AES-256-GCM.
 */
export function encryptSecret(plaintext: string): string {
  const key = getEncryptionKey();
  const iv = randomBytes(IV_LENGTH_BYTES);
  const cipher = createCipheriv(AES_ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH_BYTES,
  });

  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

/**
 * Decrypts and authenticates AES-256-GCM ciphertexts produced by `encryptSecret`.
 */
export function decryptSecret(ciphertext: string): string {
  const parts = ciphertext.split(':');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted payload');
  }

  const [ivHex, authTagHex, payloadHex] = parts;
  if (
    !HEX_IV_REGEX.test(ivHex) ||
    !HEX_TAG_REGEX.test(authTagHex) ||
    !HEX_DATA_REGEX.test(payloadHex) ||
    payloadHex.length % 2 !== 0
  ) {
    throw new Error('Malformed encrypted payload');
  }

  const key = getEncryptionKey();
  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(authTagHex, 'hex');
  const encrypted = Buffer.from(payloadHex, 'hex');

  const decipher = createDecipheriv(AES_ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH_BYTES,
  });
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([
    decipher.update(encrypted),
    decipher.final(),
  ]);

  return decrypted.toString('utf8');
}
