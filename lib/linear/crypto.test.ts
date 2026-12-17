import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { decryptLinearToken, encryptLinearToken } from "@/lib/linear/crypto";

const TEST_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

describe("lib/linear/crypto", () => {
  const originalLinearKey = process.env.LINEAR_TOKEN_ENCRYPTION_KEY;
  const originalWebhookKey = process.env.WEBHOOK_SECRET_KEY;

  beforeEach(() => {
    process.env.LINEAR_TOKEN_ENCRYPTION_KEY = TEST_KEY;
    delete process.env.WEBHOOK_SECRET_KEY;
  });

  afterEach(() => {
    if (originalLinearKey === undefined) delete process.env.LINEAR_TOKEN_ENCRYPTION_KEY;
    else process.env.LINEAR_TOKEN_ENCRYPTION_KEY = originalLinearKey;

    if (originalWebhookKey === undefined) delete process.env.WEBHOOK_SECRET_KEY;
    else process.env.WEBHOOK_SECRET_KEY = originalWebhookKey;
  });

  it("encrypts and decrypts tokens symmetrically with unique IVs", () => {
    const raw = "lin_oauth_secret_token_12345";
    const enc1 = encryptLinearToken(raw);
    const enc2 = encryptLinearToken(raw);

    expect(enc1).not.toBe(raw);
    expect(enc1).not.toBe(enc2);
    expect(decryptLinearToken(enc1)).toBe(raw);
    expect(decryptLinearToken(enc2)).toBe(raw);
  });

  it("falls back to WEBHOOK_SECRET_KEY when LINEAR_TOKEN_ENCRYPTION_KEY is unset", () => {
    delete process.env.LINEAR_TOKEN_ENCRYPTION_KEY;
    process.env.WEBHOOK_SECRET_KEY = TEST_KEY;

    const enc = encryptLinearToken("lin_api_fallback_test");
    expect(decryptLinearToken(enc)).toBe("lin_api_fallback_test");
  });

  it("rejects tampered ciphertext", () => {
    const enc = encryptLinearToken("lin_api_secret");
    const flippedLast = enc.endsWith("0") ? `${enc.slice(0, -1)}1` : `${enc.slice(0, -1)}0`;
    expect(() => decryptLinearToken(flippedLast)).toThrow();
  });

  it("throws when no valid encryption key is configured", () => {
    delete process.env.LINEAR_TOKEN_ENCRYPTION_KEY;
    delete process.env.WEBHOOK_SECRET_KEY;
    expect(() => encryptLinearToken("abc")).toThrow(/LINEAR_TOKEN_ENCRYPTION_KEY/);
  });
});
