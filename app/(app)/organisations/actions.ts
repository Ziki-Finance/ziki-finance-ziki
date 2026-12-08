"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth-helpers";
import { securityReturnPath } from "@/lib/security-return-path";
import { fieldError } from "@/lib/form-errors";
import {
  ACCEPT_INVITE_RATE_LIMIT,
  CREATE_INVITE_RATE_LIMIT,
  acceptInvite,
  createInvite,
  deliverInvite,
  destinationForInviteInput,
  inviteUrl,
  revokeInvite,
  type InviteDelivery,
} from "@/lib/invites";
import { acceptShareLink, resetShareLink, revokeShareLink } from "@/lib/share-invites";
import { prisma } from "@/lib/prisma";
import { isAdminOfOrganisation } from "@/lib/agents/membership";
import { invalidateAllWorkflows } from "@/lib/workflow";
import { organisationApprovalsSchema, organisationReviewSchema } from "@/lib/workflow-config";

import { RATE_LIMIT_MESSAGE, consumeRateLimit } from "@/lib/rate-limit";
import {
  CREATE_ORGANISATION_RATE_LIMIT,
  createOrganisation,
  createOrganisationSchema,
  deleteOrganisation,
  memberOrganisationById,
  promoteFirstZeduOwner,
  renameOrganisation,
  setActiveOrganisationCookie,
  setOrganisationArchived,
  type PromoteOwnerResult,
} from "@/lib/organisations";
import { refererProjectRef } from "@/lib/referer-path";
import { orgPath } from "@/lib/project-paths";

/**
 * The organisation picker's actions (#444), and the organisation admin's actions
 * behind /org. Each acts as the signed-in person and only ever on organisations
 * they belong to; lib/organisations.ts and lib/invites.ts hold the rules.
 */

/** The organisation admin area. It always shows the organisation this device is working in. */
/** The org Settings page the action came from (`/<org>/<project>/org/settings`, #project-urls). */
async function orgSettingsPath(): Promise<string> {
  const slug = await refererProjectRef();
  return slug ? orgPath(slug) : "/home";
}

export type OrganisationFormResult = {
  error?: string;
  field?: string;
  fieldErrors?: Record<string, string>;
  /** #537: the name to confirm before a second organisation with it is created. */
  duplicateName?: string;
};

/** Work in this organisation on this device, and open its project (#project-urls): the one given, else its first. */
async function enterOrganisation(organisationId: string, next?: string | null): Promise<never> {
  await setActiveOrganisationCookie(organisationId);
  revalidatePath("/", "layout");
  // Back to where the person was going, if that was Security (a site they scanned on the public page).
  // Otherwise /home opens the first project of the organisation just made current, or its Projects page when it has none.
  redirect(next ?? "/home");
}

/**
 * Open one of the person's organisations. An id they aren't a member of changes
 * nothing and says nothing about whether that organisation exists.
 */
export async function selectOrganisationAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const organisation = await memberOrganisationById(prisma, user.id, String(formData.get("organisationId") ?? ""));
  if (!organisation) redirect("/organisations");
  if (organisation.archivedAt) {
    redirect(`/organisations?error=${encodeURIComponent("Restore this organisation before opening it.")}`);
  }
  await enterOrganisation(organisation.id);
}

/** Create an organisation owned by the person, with its Web project, and enter it. */
export async function createOrganisationAction(
  _previous: OrganisationFormResult | undefined,
  formData: FormData,
): Promise<OrganisationFormResult> {
  const user = await requireUser();
  const input = { name: formData.get("name") ?? "" };

  // Typos don't count against the limit; only real attempts do.
  const parsed = createOrganisationSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return fieldError("name", issue?.message ?? "Check the name.");
  }
  if (!(await consumeRateLimit(`organisation-create:${user.id}`, CREATE_ORGANISATION_RATE_LIMIT)).allowed) {
    return { error: RATE_LIMIT_MESSAGE };
  }

  const confirmDuplicate = formData.get("confirmDuplicate");
  const result = await createOrganisation(prisma, user, {
    ...input,
    ...(typeof confirmDuplicate === "string" && confirmDuplicate ? { confirmDuplicate } : {}),
  });
  if (!result.ok) {
    const error = fieldError(result.field ?? "name", result.error);
    return result.duplicateName ? { ...error, duplicateName: result.duplicateName } : error;
  }
  return enterOrganisation(result.organisation.id, securityReturnPath(formData.get("next")));
}

/** Rename a organisation the person owns; the slug stays the same. */
export async function renameOrganisationAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const organisationId = String(formData.get("organisationId") ?? "");
  const organisation = await memberOrganisationById(prisma, user.id, organisationId);
  if (!organisation) redirect("/organisations");

  const result = await renameOrganisation(prisma, user.id, organisationId, formData.get("name"));
  if (!result.ok) {
    redirect(`${await orgSettingsPath()}?error=${encodeURIComponent(result.error)}`);
  }

  revalidatePath("/", "layout");
  redirect(`${await orgSettingsPath()}?notice=${encodeURIComponent("Organisation renamed.")}`);
}

/**
 * The organisation's human approval settings (#human-approval-gate): its own rules, added to the defaults and before
 * each project's, and how many people approve a held idea or pull request in projects that set no count of their own.
 * Owners and admins.
 */
export async function updateOrganisationHumanApprovalAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const organisationId = String(formData.get("organisationId") ?? "");
  const organisation = await memberOrganisationById(prisma, user.id, organisationId);
  if (!organisation) redirect("/organisations");
  const back = await orgSettingsPath();
  if (!(await isAdminOfOrganisation(user, organisationId))) {
    redirect(`${back}?section=approval&error=${encodeURIComponent("Only owners and admins can change the human approval settings.")}`);
  }
  const rules = String(formData.get("humanApprovalRules") ?? "").trim();
  if (rules.length > 8000) redirect(`${back}?section=approval&error=${encodeURIComponent("Human approval rules must be 8,000 characters or fewer.")}`);
  const needed = organisationApprovalsSchema.safeParse(Number(formData.get("humanApprovalsNeeded")));
  if (!needed.success) redirect(`${back}?section=approval&error=${encodeURIComponent(needed.error.issues[0]?.message ?? "Check the number of approvals.")}`);
  await prisma.organisation.update({
    where: { id: organisationId },
    data: { humanApprovalRules: rules || null, humanApprovalsNeeded: needed.data },
  });
  // Every project without its own count reads the organisation's.
  invalidateAllWorkflows();
  revalidatePath("/", "layout");
  redirect(`${back}?section=approval&notice=${encodeURIComponent("Human approval settings saved.")}`);
}

/**
 * #jev-review: how many people (the filer may be one, #1643) approve an idea Jev held for review, and for escalated review.
 * A held idea keeps the count it was held with; a new count applies to ideas held from now on. Owners and admins.
 */
export async function updateOrganisationReviewAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const organisationId = String(formData.get("organisationId") ?? "");
  const organisation = await memberOrganisationById(prisma, user.id, organisationId);
  if (!organisation) redirect("/organisations");
  const back = await orgSettingsPath();
  if (!(await isAdminOfOrganisation(user, organisationId))) {
    redirect(`${back}?section=review&error=${encodeURIComponent("Only owners and admins can change the ticket review settings.")}`);
  }
  const parsed = organisationReviewSchema.safeParse({
    reviewApprovalsNeeded: Number(formData.get("reviewApprovalsNeeded")),
    escalatedReviewApprovalsNeeded: Number(formData.get("escalatedReviewApprovalsNeeded")),
  });
  if (!parsed.success) redirect(`${back}?section=review&error=${encodeURIComponent(parsed.error.issues[0]?.message ?? "Check the number of approvals.")}`);
  await prisma.organisation.update({ where: { id: organisationId }, data: parsed.data });
  revalidatePath("/", "layout");
  redirect(`${back}?section=review&notice=${encodeURIComponent("Ticket review settings saved.")}`);
}

/**
 * Archive or restore a organisation the person owns. Archiving happens in /org;
 * an archived organisation can't be opened, so it is restored from /organisations.
 */
export async function setOrganisationArchivedAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const organisationId = String(formData.get("organisationId") ?? "");
  const organisation = await memberOrganisationById(prisma, user.id, organisationId);
  if (!organisation) redirect("/organisations");

  const archived = String(formData.get("archived") ?? "") === "true";
  const result = await setOrganisationArchived(prisma, user.id, organisationId, archived);
  if (!result.ok) {
    redirect(`${archived ? await orgSettingsPath() : "/organisations"}?${archived ? "section=lifecycle&" : ""}error=${encodeURIComponent(result.error)}`);
  }

  revalidatePath("/", "layout");
  redirect(`/organisations?notice=${encodeURIComponent(archived ? "Organisation archived." : "Organisation restored.")}`);
}

/** Delete an empty organisation after the owner types its name. */
export async function deleteOrganisationAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const organisationId = String(formData.get("organisationId") ?? "");
  const organisation = await memberOrganisationById(prisma, user.id, organisationId);
  if (!organisation) redirect("/organisations");

  const result = await deleteOrganisation(prisma, user.id, organisationId, formData.get("confirmName"));
  if (!result.ok) {
    redirect(`${await orgSettingsPath()}?section=lifecycle&error=${encodeURIComponent(result.error)}`);
  }

  revalidatePath("/", "layout");
  redirect(`/organisations?notice=${encodeURIComponent("Organisation deleted.")}`);
}

/** How many addresses one Invite takes at a time. */
const INVITE_BATCH_MAX = 20;

export type InviteOutcome =
  | { ok: true; email: string; delivery: InviteDelivery; link: string }
  | { ok: false; email: string; error: string };

export type InviteByEmailActionResult = { outcomes: InviteOutcome[] } | { error: string };

/**
 * An owner or admin invites one or many people by email (#team): addresses separated by commas, spaces or new lines.
 * Each gets their own single-use link, emailed or told in Ziki when it can be; the outcome for each is returned.
 */
export async function inviteByEmailAction(
  _previous: InviteByEmailActionResult | undefined,
  formData: FormData,
): Promise<InviteByEmailActionResult> {
  const user = await requireUser();
  const organisationId = String(formData.get("organisationId") ?? "");
  const emails = [...new Set(String(formData.get("emails") ?? "").split(/[\s,;]+/).map((email) => email.trim()).filter(Boolean))];
  if (emails.length === 0) return { error: "Enter at least one email address." };
  if (emails.length > INVITE_BATCH_MAX) return { error: `Invite at most ${INVITE_BATCH_MAX} people at a time.` };
  if (!(await consumeRateLimit(`organisation-invite:${user.id}`, CREATE_INVITE_RATE_LIMIT)).allowed) {
    return { error: RATE_LIMIT_MESSAGE };
  }

  const outcomes: InviteOutcome[] = [];
  for (const email of emails) {
    const result = await createInvite(prisma, user, { organisationId, email });
    if (!result.ok) {
      outcomes.push({ ok: false, email, error: result.error });
      continue;
    }
    let delivery: InviteDelivery = "manual";
    try {
      delivery = await deliverInvite(prisma, {
        invite: result.invite,
        rawToken: result.rawToken,
        organisationId: result.organisation.id,
        organisationName: result.organisation.name,
        inviter: { id: user.id, name: user.name || user.email || "Someone" },
      });
    } catch (error) {
      // The invite exists and the inviter still gets the link to send.
      console.error("[invites] could not tell the invitee", {
        inviteId: result.invite.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
    outcomes.push({ ok: true, email: result.invite.email, delivery, link: inviteUrl(result.rawToken) });
  }

  revalidatePath("/[org]/old_settings", "layout");
  return { outcomes };
}

export type ResetShareLinkActionResult = { ok: true; url: string } | { ok: false; error: string };

/** A new invite link for the organisation (#invite-link); the old one stops working. */
export async function resetShareLinkAction(organisationId: string): Promise<ResetShareLinkActionResult> {
  const user = await requireUser();
  if (!(await consumeRateLimit(`organisation-share:${user.id}`, CREATE_INVITE_RATE_LIMIT)).allowed) {
    return { ok: false, error: RATE_LIMIT_MESSAGE };
  }
  const result = await resetShareLink(prisma, user, { organisationId });
  if (!result.ok) return result;
  revalidatePath("/[org]/old_settings", "layout");
  return { ok: true, url: result.url };
}

/** Turn off the organisation's invite link (#invite-link). */
export async function revokeShareLinkAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const result = await revokeShareLink(prisma, user, String(formData.get("linkId") ?? ""));
  if (result.ok) revalidatePath("/[org]/old_settings", "layout");
}

/**
 * Join via a share link. Called from the join page after Google sign-in, or
 * from the Join button if the person is already signed in.
 */
export async function acceptShareLinkAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const token = String(formData.get("token") ?? "");
  const back = `/join/${token}`;
  if (!(await consumeRateLimit(`organisation-share-accept:${user.id}`, ACCEPT_INVITE_RATE_LIMIT)).allowed) {
    redirect(`${back}?error=rate`);
  }

  const result = await acceptShareLink(prisma, token, user);
  if (!result.ok) redirect(`${back}?error=${result.reason}`);
  return enterOrganisation(result.organisation.id);
}

/** Withdraw a link that hasn't been used. */
export async function revokeInviteAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const result = await revokeInvite(prisma, user, String(formData.get("inviteId") ?? ""));
  if (result.ok) revalidatePath("/[org]/old_settings", "layout");
}

export type AcceptInviteActionResult = { error?: string };

/** Accept an invite, by its link or from the organisations page. */
export async function acceptInviteAction(
  _previous: AcceptInviteActionResult | undefined,
  formData: FormData,
): Promise<AcceptInviteActionResult> {
  const user = await requireUser();
  if (!(await consumeRateLimit(`organisation-accept:${user.id}`, ACCEPT_INVITE_RATE_LIMIT)).allowed) {
    return { error: RATE_LIMIT_MESSAGE };
  }

  const token = formData.get("token");
  const inviteId = formData.get("inviteId");
  const result = await acceptInvite(
    prisma,
    typeof token === "string" && token
      ? { token }
      : { inviteId: typeof inviteId === "string" ? inviteId : "" },
    user,
  );
  if (!result.ok) return { error: result.error };
  return enterOrganisation(result.organisation.id);
}

/** Paste an invite link to open it. */
export async function openInviteLinkAction(
  _previous: OrganisationFormResult | undefined,
  formData: FormData,
): Promise<OrganisationFormResult> {
  await requireUser();
  const destination = destinationForInviteInput(String(formData.get("link") ?? ""));
  if (!destination) {
    return fieldError("link", "That isn't a Ziki invite link. Paste the whole link from the invite.");
  }
  redirect(destination);
}

/** The site's super admin makes an existing Zedu member its first owner. */
export async function promoteZeduOwnerAction(
  _previous: PromoteOwnerResult | undefined,
  formData: FormData,
): Promise<PromoteOwnerResult> {
  const user = await requireUser();
  const result = await promoteFirstZeduOwner(prisma, user, formData.get("email"));
  if (result.ok) revalidatePath("/organisations");
  return result;
}
