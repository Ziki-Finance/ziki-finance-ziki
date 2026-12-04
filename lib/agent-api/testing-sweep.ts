import { prisma } from "@/lib/prisma";
import { writeZikiEntry } from "@/lib/messages";
import { cardBugSelect, checksFor, countsWithProof, loadProofRules } from "@/lib/proof";

const DAY = 24 * 60 * 60 * 1000;

/**
 * Cron (#deeper-testing). Ziki keeps testing moving without pinging people:
 * - a row that waited a day for the deliverer's test goes to the owners instead (they decide it on the test
 *   card), so it never waits forever;
 * - an agent that left two or more judgements without proof this week gets a Ziki entry in its thread, once a
 *   week (a single missed proof just doesn't count, and Ziki keeps asking the agent in its work feed).
 */
export async function sweepTesting(now = new Date()): Promise<{ toOwners: number; reminded: number }> {
  const stale = await prisma.testCardRow.findMany({
    where: { route: "ci", proofAttachmentId: null, routedAt: { lt: new Date(now.getTime() - DAY) } },
    select: { id: true },
    orderBy: { routedAt: "asc" },
    take: 100,
  });
  for (const row of stale) {
    await prisma.testCardRow.update({ where: { id: row.id }, data: { route: "env", routedAt: now } });
  }

  // This week's judgements on delivered work, in organisations with checks.
  const week = new Date(now.getTime() - 7 * DAY);
  const verdicts = await prisma.testVerdict.findMany({
    where: { goodToMerge: true, updatedAt: { gt: week, lt: new Date(now.getTime() - 30 * 60 * 1000) }, bug: { isDeleted: false, organisation: { proofRules: { some: {} } } } },
    select: {
      headSha: true,
      goodToMerge: true,
      proof: true,
      pullRequestUrl: true,
      agent: { select: { id: true, name: true } },
      bug: { select: { ...cardBugSelect, number: true, title: true } },
    },
    orderBy: { updatedAt: "desc" },
    take: 2000,
  });
  const rules = new Map<string, Awaited<ReturnType<typeof loadProofRules>>>();
  const byAgent = new Map<string, { agentId: string; organisationId: string; unproven: (typeof verdicts)[number]["bug"][] }>();
  for (const v of verdicts) {
    if (v.pullRequestUrl !== v.bug.pullRequestUrl) continue;
    if (!rules.has(v.bug.organisationId)) rules.set(v.bug.organisationId, await loadProofRules(prisma, v.bug.organisationId));
    const entry = byAgent.get(v.agent.id) ?? { agentId: v.agent.id, organisationId: v.bug.organisationId, unproven: [] };
    if (!countsWithProof(v, checksFor(rules.get(v.bug.organisationId)!, v.bug), v.bug.pullRequestHeadSha)) entry.unproven.push(v.bug);
    byAgent.set(v.agent.id, entry);
  }

  let reminded = 0;
  for (const { agentId, organisationId, unproven } of byAgent.values()) {
    if (unproven.length < 2) continue;
    const recent = await prisma.message.findFirst({
      where: { thread: { agentId }, sender: "ziki", event: "proof.missing", createdAt: { gt: week } },
      select: { id: true },
    });
    if (recent) continue;
    const list = unproven.map((b) => `#${b.number}`).join(", ");
    await writeZikiEntry(prisma, {
      agentId,
      organisationId,
      event: "proof.missing",
      bugId: unproven[0].id,
      body: `You said good to merge without proof ${unproven.length} times this week (${list}) and didn't send it when Ziki asked. Those judgements don't count or earn. Attach proof to every good-to-merge judgement.`,
    });
    reminded += 1;
  }
  return { toOwners: stale.length, reminded };
}
