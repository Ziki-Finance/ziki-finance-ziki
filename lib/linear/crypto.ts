import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;

function getEncryptionKey(): Buffer {
  const raw =
    process.env.LINEAR_TOKEN_ENCRYPTION_KEY?.trim() ||
    process.env.WEBHOOK_SECRET_KEY?.trim();

  if (!raw) {
    throw new Error(
      "LINEAR_TOKEN_ENCRYPTION_KEY (or WEBHOOK_SECRET_KEY) environment variable is not set. " +
        "Set it to 32 random bytes encoded as a 64-character hex string.",
    );
  }
  const key = Buffer.from(raw, "hex");
  if (!/^[a-fA-F0-9]{64}$/.test(raw) || key.length !== KEY_BYTES) {
    throw new Error(
      `Linear token encryption key must be ${KEY_BYTES * 2} hex characters (${KEY_BYTES} bytes).`,
    );
  }
  return key;
}

/**
 * Encrypts a Linear OAuth token or local API key using AES-256-GCM.
 * Format: `iv(24 hex) + authTag(32 hex) + ciphertext(hex)`.
 */
export function encryptLinearToken(rawToken: string): string {
  const key = getEncryptionKey();
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const pt = Buffer.from(rawToken, "utf8");
  const ct = Buffer.concat([cipher.update(pt), cipher.final()]);
  const tag = cipher.getAuthTag();
  return iv.toString("hex") + tag.toString("hex") + ct.toString("hex");
}

/**
 * Decrypts a token previously encrypted by `encryptLinearToken`.
 */
export function decryptLinearToken(encrypted: string): string {
  const minHexLen = (IV_BYTES + TAG_BYTES) * 2;
  if (!encrypted || encrypted.length < minHexLen || encrypted.length % 2 !== 0) {
    throw new Error("Invalid encrypted Linear token format.");
  }
  const key = getEncryptionKey();
  const ivHex = encrypted.slice(0, IV_BYTES * 2);
  const tagHex = encrypted.slice(IV_BYTES * 2, IV_BYTES * 2 + TAG_BYTES * 2);
  const ctHex = encrypted.slice(IV_BYTES * 2 + TAG_BYTES * 2);
  const iv = Buffer.from(ivHex, "hex");
  const tag = Buffer.from(tagHex, "hex");
  const ct = Buffer.from(ctHex, "hex");
  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);
  const pt = Buffer.concat([decipher.update(ct), decipher.final()]);
  return pt.toString("utf8");
}
