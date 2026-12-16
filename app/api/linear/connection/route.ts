import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireLinearOrgAdmin } from "@/lib/linear/auth";
import { decryptLinearToken } from "@/lib/linear/crypto";
import { revokeLinearOAuthToken } from "@/lib/linear/oauth";

export const runtime = "nodejs";

/**
 * DELETE /api/linear/connection?organisationId=<id>
 * Disconnects Linear from the organisation and removes project mappings.
 * Preserves all existing Ziki issues.
 */
export async function DELETE(request: NextRequest) {
  const organisationId = request.nextUrl.searchParams.get("organisationId")?.trim();
  if (!organisationId) {
    return NextResponse.json({ error: "organisationId is required." }, { status: 400 });
  }

  const authResult = await requireLinearOrgAdmin(organisationId);
  if (!authResult.ok) return authResult.response;

  const existing = await prisma.linearConnection.findUnique({
    where: { organisationId },
    select: { id: true, authType: true, accessTokenEncrypted: true },
  });
  if (!existing) {
    return NextResponse.json({ ok: true });
  }

  if (existing.authType === "oauth") {
    try {
      const token = decryptLinearToken(existing.accessTokenEncrypted);
      await revokeLinearOAuthToken(token);
    } catch {
      // Best-effort revocation; still remove the local connection.
    }
  }

  await prisma.linearConnection.delete({ where: { id: existing.id } });
  return NextResponse.json({ ok: true });
}
