import { NextResponse } from "next/server";
import { optionalUser, type SessionAppUser } from "@/lib/auth-helpers";
import { isAdminOfOrganisation } from "@/lib/agents/membership";

export type OrgAdminAuthResult =
  | { ok: true; user: SessionAppUser }
  | { ok: false; response: NextResponse };

/**
 * Verifies the caller is signed in and is an owner, admin, or site super_admin
 * of the target organisation.
 */
export async function requireLinearOrgAdmin(organisationId: string): Promise<OrgAdminAuthResult> {
  const user = await optionalUser();
  if (!user) {
    return { ok: false, response: NextResponse.json({ error: "Authentication required." }, { status: 401 }) };
  }
  const allowed = await isAdminOfOrganisation(user, organisationId);
  if (!allowed) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Only organisation owners and admins can manage Linear integrations." },
        { status: 403 },
      ),
    };
  }
  return { ok: true, user };
}
