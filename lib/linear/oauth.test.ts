import { afterEach, describe, expect, it } from "vitest";
import {
  buildLinearAuthorizeUrl,
  decodeLinearOAuthState,
  encodeLinearOAuthState,
  isLinearOAuthConfigured,
  isLocalLinearApiKeyEnabled,
  oauthStatesMatch,
} from "@/lib/linear/oauth";

describe("lib/linear/oauth", () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalClientId = process.env.LINEAR_CLIENT_ID;
  const originalClientSecret = process.env.LINEAR_CLIENT_SECRET;

  afterEach(() => {
    (process.env as Record<string, string | undefined>).NODE_ENV = originalNodeEnv;
    if (originalClientId === undefined) delete process.env.LINEAR_CLIENT_ID;
    else process.env.LINEAR_CLIENT_ID = originalClientId;
    if (originalClientSecret === undefined) delete process.env.LINEAR_CLIENT_SECRET;
    else process.env.LINEAR_CLIENT_SECRET = originalClientSecret;
  });

  it("reports unconfigured gracefully without throwing when Linear OAuth env vars are unset", () => {
    delete process.env.LINEAR_CLIENT_ID;
    delete process.env.LINEAR_CLIENT_SECRET;
    expect(isLinearOAuthConfigured()).toBe(false);

    process.env.LINEAR_CLIENT_ID = "only_id";
    expect(isLinearOAuthConfigured()).toBe(false);

    process.env.LINEAR_CLIENT_SECRET = "and_secret";
    expect(isLinearOAuthConfigured()).toBe(true);
  });

  it("encodes and decodes OAuth state and sanitizes returnTo against open redirects", () => {
    const encoded = encodeLinearOAuthState({
      orgId: "org_123",
      orgSlug: "acme",
      returnTo: "/projects/web/settings?section=integrations",
    });
    const decoded = decodeLinearOAuthState(encoded);
    expect(decoded).not.toBeNull();
    expect(decoded?.orgId).toBe("org_123");
    expect(decoded?.orgSlug).toBe("acme");
    expect(decoded?.returnTo).toBe("/projects/web/settings?section=integrations");

    const evilEncoded = encodeLinearOAuthState({
      orgId: "org_123",
      orgSlug: "acme",
      returnTo: "https://evil.example/phish",
    });
    const evilDecoded = decodeLinearOAuthState(evilEncoded);
    expect(evilDecoded?.returnTo).toBe("/acme/settings/integrations");
  });

  it("compares OAuth state strings in constant time", () => {
    expect(oauthStatesMatch("abc123", "abc123")).toBe(true);
    expect(oauthStatesMatch("abc123", "abc124")).toBe(false);
    expect(oauthStatesMatch("abc123", "abc")).toBe(false);
    expect(oauthStatesMatch(null, "abc")).toBe(false);
  });

  it("builds a Linear authorize URL with actor=app and expected scopes", () => {
    const url = new URL(
      buildLinearAuthorizeUrl({
        clientId: "client_123",
        redirectUri: "https://ziki.dev/api/linear/oauth/callback",
        state: "state_xyz",
      }),
    );
    expect(url.origin).toBe("https://linear.app");
    expect(url.pathname).toBe("/oauth/authorize");
    expect(url.searchParams.get("client_id")).toBe("client_123");
    expect(url.searchParams.get("actor")).toBe("app");
    expect(url.searchParams.get("scope")).toContain("issues:create");
    expect(url.searchParams.get("state")).toBe("state_xyz");
  });

  it("disables local Personal API Key auth in production", () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    expect(isLocalLinearApiKeyEnabled()).toBe(false);

    (process.env as Record<string, string | undefined>).NODE_ENV = "development";
    expect(isLocalLinearApiKeyEnabled()).toBe(true);
  });
});
