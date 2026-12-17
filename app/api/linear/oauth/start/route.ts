import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { requireUser } from "@/lib/auth-helpers";
import { isAdminOfOrganisation } from "@/lib/agents/membership";
import { getRequestOrigin } from "@/lib/auth-origin";
import { appCookieOptions } from "@/lib/cookie-options";
import { prisma } from "@/lib/prisma";
import { safeCallbackUrl } from "@/lib/safe-callback-url";
import {
  buildLinearAuthorizeUrl,
  encodeLinearOAuthState,
  getLinearOAuthConfig,
  LINEAR_OAUTH_STATE_COOKIE,
  linearOAuthRedirectUri,
} from "@/lib/linear/oauth";

export const runtime = "nodejs";

/**
 * GET /api/linear/oauth/start?org=<slug>&returnTo=<path>
 * Starts the organisation-level Linear OAuth 2.0 flow.
 * Allowed for organisation owners, admins, and site super admins.
 */
export async function GET(request: NextRequest) {
  const origin = getRequestOrigin(request);
  const orgSlug = request.nextUrl.searchParams.get("org")?.trim();
  if (!orgSlug) {
    return NextResponse.redirect(new URL("/organisations", origin));
  }

  const user = await requireUser();
  const org = await prisma.organisation.findUnique({
    where: { slug: orgSlug },
    select: { id: true, slug: true },
  });
  if (!org || !(await isAdminOfOrganisation(user, org.id))) {
    return NextResponse.redirect(new URL("/home", origin));
  }

  const defaultReturn = `/${encodeURIComponent(org.slug)}/settings/integrations`;
  const returnTo = safeCallbackUrl(request.nextUrl.searchParams.get("returnTo"), defaultReturn);
  const fallbackUrl = new URL(returnTo, origin);

  const oauthConfig = getLinearOAuthConfig();
  if (!oauthConfig) {
    fallbackUrl.searchParams.set("linear", "unavailable");
    return NextResponse.redirect(fallbackUrl);
  }

  const state = encodeLinearOAuthState({
    orgId: org.id,
    orgSlug: org.slug,
    returnTo,
  });

  const cookieOpts = appCookieOptions(600);
  (await cookies()).set(LINEAR_OAUTH_STATE_COOKIE, state, cookieOpts);

  const authorizeUrl = buildLinearAuthorizeUrl({
    clientId: oauthConfig.clientId,
    redirectUri: linearOAuthRedirectUri(origin),
    state,
  });

  const response = NextResponse.redirect(authorizeUrl);
  response.cookies.set(LINEAR_OAUTH_STATE_COOKIE, state, cookieOpts);
  return response;
}
