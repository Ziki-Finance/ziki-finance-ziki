import { randomBytes, timingSafeEqual } from "node:crypto";
import { safeCallbackUrl } from "@/lib/safe-callback-url";

export const LINEAR_OAUTH_STATE_COOKIE = "ziki_linear_oauth_state";
export const LINEAR_OAUTH_SCOPES = [
  "read",
  "write",
  "issues:create",
  "comments:create",
] as const;

const LINEAR_AUTHORIZE_URL = "https://linear.app/oauth/authorize";
const LINEAR_TOKEN_URL = "https://api.linear.app/oauth/token";
const LINEAR_REVOKE_URL = "https://api.linear.app/oauth/revoke";

export type LinearOAuthStatePayload = {
  nonce: string;
  orgId: string;
  orgSlug: string;
  returnTo: string;
};

export type LinearTokenResponse = {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  token_type?: string;
};

export function getLinearOAuthConfig(): { clientId: string; clientSecret: string } | null {
  const clientId = process.env.LINEAR_CLIENT_ID?.trim();
  const clientSecret = process.env.LINEAR_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

export function isLinearOAuthConfigured(): boolean {
  return getLinearOAuthConfig() !== null;
}

/**
 * Local-only Personal API Key fallback. Always disabled in production.
 */
export function isLocalLinearApiKeyEnabled(): boolean {
  return process.env.NODE_ENV !== "production";
}

export function linearOAuthRedirectUri(origin: string): string {
  return new URL("/api/linear/oauth/callback", origin).toString();
}

export function encodeLinearOAuthState(input: {
  orgId: string;
  orgSlug: string;
  returnTo: string;
}): string {
  const payload: LinearOAuthStatePayload = {
    nonce: randomBytes(24).toString("base64url"),
    orgId: input.orgId,
    orgSlug: input.orgSlug,
    returnTo: safeCallbackUrl(input.returnTo, `/${encodeURIComponent(input.orgSlug)}/settings/integrations`),
  };
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function decodeLinearOAuthState(encoded: string | null | undefined): LinearOAuthStatePayload | null {
  if (!encoded) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as Partial<LinearOAuthStatePayload>;
    if (
      typeof parsed.nonce !== "string" ||
      parsed.nonce.length < 16 ||
      typeof parsed.orgId !== "string" ||
      !parsed.orgId ||
      typeof parsed.orgSlug !== "string" ||
      !parsed.orgSlug ||
      typeof parsed.returnTo !== "string"
    ) {
      return null;
    }
    return {
      nonce: parsed.nonce,
      orgId: parsed.orgId,
      orgSlug: parsed.orgSlug,
      returnTo: safeCallbackUrl(parsed.returnTo, `/${encodeURIComponent(parsed.orgSlug)}/settings/integrations`),
    };
  } catch {
    return null;
  }
}

export function oauthStatesMatch(
  cookieState: string | null | undefined,
  queryState: string | null | undefined,
): boolean {
  if (!cookieState || !queryState) return false;
  const a = Buffer.from(cookieState, "utf8");
  const b = Buffer.from(queryState, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function buildLinearAuthorizeUrl(params: {
  clientId: string;
  redirectUri: string;
  state: string;
}): string {
  const url = new URL(LINEAR_AUTHORIZE_URL);
  url.searchParams.set("client_id", params.clientId);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", LINEAR_OAUTH_SCOPES.join(","));
  url.searchParams.set("actor", "app");
  url.searchParams.set("state", params.state);
  return url.toString();
}

export async function exchangeLinearOAuthCode(params: {
  code: string;
  redirectUri: string;
}): Promise<LinearTokenResponse> {
  const config = getLinearOAuthConfig();
  if (!config) {
    throw new Error("Linear OAuth is not configured (LINEAR_CLIENT_ID / LINEAR_CLIENT_SECRET).");
  }
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: params.code,
    redirect_uri: params.redirectUri,
    client_id: config.clientId,
    client_secret: config.clientSecret,
  });

  const res = await fetch(LINEAR_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Linear OAuth token exchange failed (${res.status}): ${text.slice(0, 200)}`);
  }
  const data = (await res.json()) as Partial<LinearTokenResponse>;
  if (!data.access_token || typeof data.access_token !== "string") {
    throw new Error("Linear OAuth token response did not include an access_token.");
  }
  return data as LinearTokenResponse;
}

export async function refreshLinearOAuthToken(refreshToken: string): Promise<LinearTokenResponse> {
  const config = getLinearOAuthConfig();
  if (!config) {
    throw new Error("Linear OAuth is not configured (LINEAR_CLIENT_ID / LINEAR_CLIENT_SECRET).");
  }
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
    client_id: config.clientId,
    client_secret: config.clientSecret,
  });

  const res = await fetch(LINEAR_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Linear OAuth token refresh failed (${res.status}): ${text.slice(0, 200)}`);
  }
  const data = (await res.json()) as Partial<LinearTokenResponse>;
  if (!data.access_token || typeof data.access_token !== "string") {
    throw new Error("Linear OAuth refresh response did not include an access_token.");
  }
  return data as LinearTokenResponse;
}

/** Best-effort revocation on disconnect; never throws. */
export async function revokeLinearOAuthToken(accessToken: string): Promise<void> {
  try {
    await fetch(LINEAR_REVOKE_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ token: accessToken }).toString(),
    });
  } catch {
    // Best-effort revocation only.
  }
}
