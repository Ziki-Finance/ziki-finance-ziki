import { prisma } from "@/lib/prisma";
import { activeIn } from "@/lib/agents/active-in";
import { isAdminOfOrganisation } from "@/lib/agents/membership";
import {
  removeAgentFromOrganisation,
  removeAgentFromProject,
  removeOwnerFromOrganisation,
  removeOwnerFromProject,
  type RemovalActor,
  type RemovalResult,
} from "@/lib/agents/agent-removal";
import { memberRemovalError, refuseMemberRemoval } from "@/lib/membership-admin";
import { isSuperAdmin } from "@/lib/roles";

/**
 * Removing several agents at once from All agents (#1740), from one project or the whole organisation, alone or with
 * their owners. The plan is what the dialog shows before you confirm: who goes, and who can't and why. Removing reads
 * the same plan again, then uses the single removals (lib/agents/agent-removal.ts), each on its own: one that
 * fails doesn't stop the rest.
 */
export type BulkRemovalInput = {
  organisationId: string;
  /** null: the whole organisation. */
  projectId: string | null;
  agentIds: string[];
  includeOwners: boolean;
};

export const BULK_REMOVAL_MAX = 500;

export type PlannedAgent = { id: string; name: string; ownerId: string; blocked: string | null };
export type PlannedOwner = {
  id: string;
  name: string;
  /** Why they can't be removed; their selected agents still are. */
  blocked: string | null;
  /** Their agents that weren't selected, and go with them. */
  otherAgents: string[];
};
export type BulkRemovalPlan = { scopeName: string; agents: PlannedAgent[]; owners: PlannedOwner[] };
export type BulkRemovalOutcome = { removed: string[]; blocked: { name: string; reason: string }[] };
export type BulkRemovalReport = { scopeName: string; agents: BulkRemovalOutcome; owners: BulkRemovalOutcome };

type Failed = { ok: false; error: string };

/** The plan covers the owners whether or not they go too, so the dialog can show them either way. */
export async function planBulkRemoval(
  actor: RemovalActor,
  input: Omit<BulkRemovalInput, "includeOwners">,
): Promise<{ ok: true; plan: BulkRemovalPlan } | Failed> {
  const ids = [...new Set(input.agentIds)];
  if (!ids.length) return { ok: false, error: "Choose at least one agent." };
  if (ids.length > BULK_REMOVAL_MAX) return { ok: false, error: `Remove at most ${BULK_REMOVAL_MAX} agents at once.` };
  const [organisation, project, isAdmin] = await Promise.all([
    prisma.organisation.findUnique({ where: { id: input.organisationId }, select: { name: true } }),
    input.projectId
      ? prisma.project.findFirst({ where: { id: input.projectId, organisationId: input.organisationId }, select: { id: true, name: true } })
      : Promise.resolve(null),
    isAdminOfOrganisation(actor, input.organisationId),
  ]);
  if (!organisation || (input.projectId && !project)) return { ok: false, error: "That project or organisation doesn't exist." };

  const here = { ...activeIn(input.organisationId), revokedAt: null };
  // Someone who isn't an admin sees only their own agents here, so nobody learns names from ids they made up.
  const found = await prisma.agent.findMany({
    where: { id: { in: ids }, ...here, ...(isAdmin ? {} : { ownerUserId: actor.id }) },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    select: { id: true, name: true, ownerUserId: true, owner: { select: { name: true, email: true } } },
  });
  if (!found.length) return { ok: false, error: "You can't remove those agents, or they have already left." };
  const ownerIds = [...new Set(found.map((agent) => agent.ownerUserId))];
  const selected = new Set(found.map((agent) => agent.id));
  const [removals, all, memberships, projectMembers, ownerCount, actorMembership] = await Promise.all([
    project ? prisma.projectAgentRemoval.findMany({ where: { projectId: project.id, agent: { ownerUserId: { in: ownerIds } } }, select: { agentId: true } }) : Promise.resolve([]),
    prisma.agent.findMany({ where: { ownerUserId: { in: ownerIds }, ...here }, orderBy: [{ name: "asc" }, { id: "asc" }], select: { id: true, name: true, ownerUserId: true } }),
    prisma.membership.findMany({ where: { organisationId: input.organisationId, userId: { in: ownerIds } }, select: { userId: true, role: true } }),
    project ? prisma.projectMembership.findMany({ where: { projectId: project.id, userId: { in: ownerIds } }, select: { userId: true } }) : Promise.resolve([]),
    prisma.membership.count({ where: { organisationId: input.organisationId, role: "owner" } }),
    prisma.membership.findUnique({ where: { organisationId_userId: { organisationId: input.organisationId, userId: actor.id } }, select: { role: true } }),
  ]);
  const gone = new Set(removals.map((row) => row.agentId));

  const agents = found.map((agent): PlannedAgent => ({
    id: agent.id,
    name: agent.name,
    ownerId: agent.ownerUserId,
    blocked: gone.has(agent.id)
      ? "Already removed from this project."
      : !project && !isAdmin
        ? "Only an organisation admin can remove an agent from the organisation."
        : null,
  }));

  let ownersLeft = ownerCount;
  const owners = ownerIds.map((id): PlannedOwner => {
    const person = found.find((agent) => agent.ownerUserId === id)!.owner;
    const target = memberships.find((row) => row.userId === id) ?? null;
    let blocked: string | null;
    if (project) {
      blocked = !isAdmin
        ? "Only an organisation admin can remove someone from a project."
        : target
          ? "They belong to the organisation, so they can open all its projects. Remove them from the organisation instead."
          : projectMembers.some((row) => row.userId === id)
            ? null
            : "They aren't a member of this project.";
    } else {
      const refusal = refuseMemberRemoval({
        actorId: actor.id,
        actorIsOwner: actorMembership?.role === "owner",
        actorIsAdmin: actorMembership?.role === "admin",
        actorIsSuperAdmin: isSuperAdmin(actor.role),
        target,
        ownerCount: ownersLeft,
      });
      blocked = refusal ? memberRemovalError(refusal) : null;
      // The last owner stays, also when several are chosen together.
      if (!refusal && target?.role === "owner") ownersLeft -= 1;
    }
    return {
      id,
      name: person.name ?? person.email.split("@")[0],
      blocked,
      otherAgents: all.filter((agent) => agent.ownerUserId === id && !selected.has(agent.id) && !gone.has(agent.id)).map((agent) => agent.name),
    };
  });
  return { ok: true, plan: { scopeName: project?.name ?? organisation.name, agents, owners } };
}

/** One removal; an unexpected failure is reported on it, so the rest still run. */
async function attempt(what: string, remove: () => Promise<RemovalResult>): Promise<string | null> {
  try {
    const result = await remove();
    return result.ok ? null : result.error;
  } catch (error) {
    console.error(`[bulk-removal] ${what}`, error);
    return "Something went wrong. Try again.";
  }
}

export async function bulkRemoveAgents(actor: RemovalActor, input: BulkRemovalInput): Promise<{ ok: true; report: BulkRemovalReport } | Failed> {
  const planned = await planBulkRemoval(actor, input);
  if (!planned.ok) return planned;
  const { plan } = planned;
  const { organisationId, projectId } = input;
  const report: BulkRemovalReport = { scopeName: plan.scopeName, agents: { removed: [], blocked: [] }, owners: { removed: [], blocked: [] } };

  // Owners first: each takes all their agents along. A blocked one's selected agents are removed below.
  const ownersGone = new Set<string>();
  for (const owner of input.includeOwners ? plan.owners : []) {
    const agentId = plan.agents.find((agent) => agent.ownerId === owner.id)!.id;
    const error =
      owner.blocked ??
      (await attempt(`owner ${owner.id}`, () =>
        projectId ? removeOwnerFromProject(actor, { agentId, projectId }) : removeOwnerFromOrganisation(actor, { agentId, organisationId }),
      ));
    if (error) {
      report.owners.blocked.push({ name: owner.name, reason: error });
      continue;
    }
    ownersGone.add(owner.id);
    report.owners.removed.push(owner.name);
    report.agents.removed.push(...owner.otherAgents);
  }
  for (const agent of plan.agents) {
    const error =
      agent.blocked ??
      (ownersGone.has(agent.ownerId)
        ? null
        : await attempt(`agent ${agent.id}`, () =>
            projectId ? removeAgentFromProject(actor, { agentId: agent.id, projectId }) : removeAgentFromOrganisation(actor, { agentId: agent.id, organisationId }),
          ));
    if (error) report.agents.blocked.push({ name: agent.name, reason: error });
    else report.agents.removed.push(agent.name);
  }
  return { ok: true, report };
}
