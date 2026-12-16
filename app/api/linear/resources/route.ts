import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireLinearOrgAdmin } from "@/lib/linear/auth";
import { fetchLinearTeamsAndProjects, LinearConnectionChangedError } from "@/lib/linear/client";

export const runtime = "nodejs";

/**
 * GET /api/linear/resources?organisationId=<id>
 * Fetches teams and projects from the connected, enabled Linear workspace.
 */
export async function GET(request: NextRequest) {
  const organisationId = request.nextUrl.searchParams.get("organisationId")?.trim();
  if (!organisationId) {
    return NextResponse.json({ error: "organisationId is required." }, { status: 400 });
  }

  const authResult = await requireLinearOrgAdmin(organisationId);
  if (!authResult.ok) return authResult.response;

  const connection = await prisma.linearConnection.findUnique({
    where: { organisationId },
    select: {
      id: true,
      linearOrgId: true,
      linearOrgName: true,
      linearOrgUrlKey: true,
      authType: true,
      accessTokenEncrypted: true,
      refreshTokenEncrypted: true,
      tokenExpiresAt: true,
      enabled: true,
    },
  });

  if (!connection) {
    return NextResponse.json({ error: "Linear is not connected for this organisation." }, { status: 404 });
  }
  if (!connection.enabled) {
    return NextResponse.json({ error: "Linear connection is disabled for this organisation." }, { status: 409 });
  }

  try {
    const teams = await fetchLinearTeamsAndProjects(connection);
    return NextResponse.json({
      workspace: {
        id: connection.linearOrgId,
        name: connection.linearOrgName,
        urlKey: connection.linearOrgUrlKey,
      },
      teams,
    });
  } catch (err) {
    if (err instanceof LinearConnectionChangedError) {
      return NextResponse.json(
        { error: "The organisation's Linear connection changed. Refresh and try again." },
        { status: 409 },
      );
    }
    const message = err instanceof Error ? err.message : "Failed to load Linear teams and projects.";
    await prisma.linearConnection
      .update({
        where: { id: connection.id },
        data: { lastError: message.slice(0, 500), lastErrorAt: new Date() },
      })
      .catch(() => null);

    return NextResponse.json(
      { error: "Could not reach Linear. Reconnect Linear if the token was revoked." },
      { status: 502 },
    );
  }
}
