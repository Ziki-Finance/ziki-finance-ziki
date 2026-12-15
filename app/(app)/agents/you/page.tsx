import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { currentOrganisationIdFor } from "@/lib/organisation-context";
import { isAgentPlatformEnabled } from "@/lib/feature-flags";
import { MANAGE_AGENTS_HREF } from "@/lib/header-nav";
import { loadPersonSummary } from "@/lib/person-summary";
import { agentsLink } from "@/app/(app)/settings/agents/agents-ui";
import { YouSummary } from "./you-summary";

export const metadata = { title: "You" };

/** You, from your card on My agents: a summary of all your stuff in the organisation you are in. */
export default async function YouPage() {
  if (!isAgentPlatformEnabled()) notFound();
  const user = await requireUser();
  const organisationId = await currentOrganisationIdFor(user.id);
  const [you, organisation] = await Promise.all([
    loadPersonSummary(user, organisationId),
    organisationId ? prisma.organisation.findUnique({ where: { id: organisationId }, select: { name: true } }) : null,
  ]);
  if (!you) notFound();
  return (
    <div className="mx-auto w-full max-w-5xl space-y-6">
      <Link href={MANAGE_AGENTS_HREF} className={`text-sm ${agentsLink}`}>
        ← My agents
      </Link>
      <YouSummary you={you} organisationName={organisation?.name ?? null} />
    </div>
  );
}
