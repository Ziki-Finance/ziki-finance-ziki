import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { requireUser } from "@/lib/auth-helpers";
import { isAdminOfOrganisation } from "@/lib/agents/membership";
import { getRequestOrigin } from "@/lib/auth-origin";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { encryptLinearToken } from "@/lib/linear/crypto";
import { fetchLinearWorkspaceInfo } from "@/lib/linear/client";
import {
  decodeLinearOAuthState,
  exchangeLinearOAuthCode,
  LINEAR_OAUTH_SCOPES,
  LINEAR_OAUTH_STATE_COOKIE,
  linearOAuthRedirectUri,
  oauthStatesMatch,
} from "@/lib/linear/oauth";

export const runtime = "nodejs";

function clearStateCookie(response: NextResponse): NextResponse {
  response.cookies.set(LINEAR_OAUTH_STATE_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return response;
}

/**
 * GET /api/linear/oauth/callback
 * Exchanges the Linear OAuth authorization code for tokens, fetches workspace info,
 * encrypts and saves `LinearConnection`, then redirects back to `returnTo`.
 */
export async function GET(request: NextRequest) {
  const origin = getRequestOrigin(request);
  const cookieStore = await cookies();
  const cookieState = cookieStore.get(LINEAR_OAUTH_STATE_COOKIE)?.value;
  const queryState = request.nextUrl.searchParams.get("state");
  const error = request.nextUrl.searchParams.get("error");
  const code = request.nextUrl.searchParams.get("code");

  const parsedState = decodeLinearOAuthState(cookieState);
  const redirectTarget = new URL(parsedState?.returnTo ?? "/organisations", origin);

  if (error === "access_denied") {
    redirectTarget.searchParams.set("linear", "cancelled");
    return clearStateCookie(NextResponse.redirect(redirectTarget));
  }

  if (error || !code || !parsedState || !oauthStatesMatch(cookieState, queryState)) {
    redirectTarget.searchParams.set("linear", "error");
    return clearStateCookie(NextResponse.redirect(redirectTarget));
  }

  const user = await requireUser();
  if (!(await isAdminOfOrganisation(user, parsedState.orgId))) {
    return clearStateCookie(NextResponse.redirect(new URL("/home", origin)));
  }

  try {
    const tokenData = await exchangeLinearOAuthCode({
      code,
      redirectUri: linearOAuthRedirectUri(origin),
    });

    const workspace = await fetchLinearWorkspaceInfo({
      authType: "oauth",
      token: tokenData.access_token,
    });

    const existingForLinearOrg = await prisma.linearConnection.findUnique({
      where: { linearOrgId: workspace.id },
      select: { organisationId: true },
    });
    if (existingForLinearOrg && existingForLinearOrg.organisationId !== parsedState.orgId) {
      redirectTarget.searchParams.set("linear", "already_connected");
      return clearStateCookie(NextResponse.redirect(redirectTarget));
    }

    const tokenExpiresAt =
      typeof tokenData.expires_in === "number"
        ? new Date(Date.now() + tokenData.expires_in * 1000)
        : null;
    const scopes = tokenData.scope
      ? tokenData.scope.split(/[,\s]+/).filter(Boolean)
      : [...LINEAR_OAUTH_SCOPES];

    await prisma.$transaction(async (tx) => {
      // Lock any existing org connection row to serialize workspace switches against concurrent mapping saves.
      const lockedRows = await tx.$queryRaw<
        Array<{ id: string; linearOrgId: string }>
      >`SELECT "id", "linearOrgId" FROM "LinearConnection" WHERE "organisationId" = ${parsedState.orgId} FOR UPDATE`;
      const existing = lockedRows[0] ?? null;

      // If switching to a different Linear workspace, clear stale project mappings atomically.
      // Preserve existing mappings when refreshing credentials for the same workspace.
      if (existing && existing.linearOrgId !== workspace.id) {
        await tx.linearProjectMapping.deleteMany({ where: { connectionId: existing.id } });
      }

      await tx.linearConnection.upsert({
        where: { organisationId: parsedState.orgId },
        create: {
          organisationId: parsedState.orgId,
          linearOrgId: workspace.id,
          linearOrgName: workspace.name,
          linearOrgUrlKey: workspace.urlKey,
          authType: "oauth",
          accessTokenEncrypted: encryptLinearToken(tokenData.access_token),
          refreshTokenEncrypted: tokenData.refresh_token
            ? encryptLinearToken(tokenData.refresh_token)
            : null,
          tokenExpiresAt,
          scopes,
          connectedByUserId: user.id,
          enabled: true,
          lastError: null,
          lastErrorAt: null,
        },
        update: {
          linearOrgId: workspace.id,
          linearOrgName: workspace.name,
          linearOrgUrlKey: workspace.urlKey,
          authType: "oauth",
          accessTokenEncrypted: encryptLinearToken(tokenData.access_token),
          refreshTokenEncrypted: tokenData.refresh_token
            ? encryptLinearToken(tokenData.refresh_token)
            : null,
          tokenExpiresAt,
          scopes,
          connectedByUserId: user.id,
          enabled: true,
          lastError: null,
          lastErrorAt: null,
        },
      });
    });

    redirectTarget.searchParams.set("linear", "connected");
    return clearStateCookie(NextResponse.redirect(redirectTarget));
  } catch (err) {
    logger.error("[linear-oauth] callback failed", err);
    redirectTarget.searchParams.set("linear", "error");
    return clearStateCookie(NextResponse.redirect(redirectTarget));
  }
}
