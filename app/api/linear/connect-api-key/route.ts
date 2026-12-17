import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireLinearOrgAdmin } from "@/lib/linear/auth";
import { encryptLinearToken } from "@/lib/linear/crypto";
import { fetchLinearWorkspaceInfo } from "@/lib/linear/client";
import { isLocalLinearApiKeyEnabled } from "@/lib/linear/oauth";

export const runtime = "nodejs";

const connectApiKeySchema = z
  .object({
    organisationId: z.string().trim().min(1),
    apiKey: z.string().trim().min(10).max(512),
  })
  .strict();

/**
 * POST /api/linear/connect-api-key
 * Local development only: connects a Linear workspace via Personal API Key.
 * Hard-gated to return 404 in production.
 */
export async function POST(request: NextRequest) {
  if (!isLocalLinearApiKeyEnabled()) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = connectApiKeySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Provide a valid organisationId and Linear API key." },
      { status: 400 },
    );
  }

  const { organisationId, apiKey } = parsed.data;
  const authResult = await requireLinearOrgAdmin(organisationId);
  if (!authResult.ok) return authResult.response;

  let workspace;
  try {
    workspace = await fetchLinearWorkspaceInfo({ authType: "api_key", token: apiKey });
  } catch {
    return NextResponse.json(
      { error: "Could not verify Linear API key. Check the key and try again." },
      { status: 400 },
    );
  }

  const existingForLinearOrg = await prisma.linearConnection.findUnique({
    where: { linearOrgId: workspace.id },
    select: { organisationId: true },
  });
  if (existingForLinearOrg && existingForLinearOrg.organisationId !== organisationId) {
    return NextResponse.json(
      { error: "This Linear workspace is already connected to another organisation." },
      { status: 409 },
    );
  }

  let encrypted: string;
  try {
    encrypted = encryptLinearToken(apiKey);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Token encryption is not configured." },
      { status: 503 },
    );
  }

  const connection = await prisma.$transaction(async (tx) => {
    // Lock any existing org connection row to serialize workspace switches against concurrent mapping saves.
    const lockedRows = await tx.$queryRaw<
      Array<{ id: string; linearOrgId: string }>
    >`SELECT "id", "linearOrgId" FROM "LinearConnection" WHERE "organisationId" = ${organisationId} FOR UPDATE`;
    const existing = lockedRows[0] ?? null;

    if (existing && existing.linearOrgId !== workspace.id) {
      await tx.linearProjectMapping.deleteMany({ where: { connectionId: existing.id } });
    }

    return tx.linearConnection.upsert({
      where: { organisationId },
      create: {
        organisationId,
        linearOrgId: workspace.id,
        linearOrgName: workspace.name,
        linearOrgUrlKey: workspace.urlKey,
        authType: "api_key",
        accessTokenEncrypted: encrypted,
        refreshTokenEncrypted: null,
        tokenExpiresAt: null,
        scopes: [],
        connectedByUserId: authResult.user.id,
        enabled: true,
        lastError: null,
        lastErrorAt: null,
      },
      update: {
        linearOrgId: workspace.id,
        linearOrgName: workspace.name,
        linearOrgUrlKey: workspace.urlKey,
        authType: "api_key",
        accessTokenEncrypted: encrypted,
        refreshTokenEncrypted: null,
        tokenExpiresAt: null,
        scopes: [],
        connectedByUserId: authResult.user.id,
        enabled: true,
        lastError: null,
        lastErrorAt: null,
      },
      select: {
        id: true,
        linearOrgId: true,
        linearOrgName: true,
        linearOrgUrlKey: true,
        authType: true,
      },
    });
  });

  return NextResponse.json({ connection });
}
