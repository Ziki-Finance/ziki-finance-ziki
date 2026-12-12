/**
 * Local scenario: the Demo owner's agents in every state the agents dock shows
 * (#agents-dock), so each robot can be seen locally:
 * - Demo Builder works on #109 (its claim's clocks start now);
 * - Demo Lead waits for you (a message about #2 you haven't read);
 * - Demo Fixer is stuck on #114 (it holds the claim, with no pull request,
 *   but over an hour undelivered, so it is open to other agents' claims);
 * - Demo Scout is idle (its key was used a minute ago) and delivered three live
 *   tickets this week, so the dock says "3 delivered" instead of Idle (#1725);
 * - Demo Tester is offline (never seen).
 *
 *   pnpm db:fixtures && pnpm db:scenario:agents-dock
 *   pnpm db:scenario:agents-dock --three   # just Lead, Fixer and Builder, for screenshots
 *   pnpm db:scenario:agents-dock --three --calm       # all three at work: the usual view
 *   pnpm db:scenario:agents-dock --three --needs-you  # all at work but Lead, which asks you something
 *   pnpm db:scenario:agents-dock --three --stuck      # all at work but Fixer, which has gone quiet on #114
 *   pnpm db:scenario:agents-dock --three --all idle     # all three seen a minute ago, with nothing to do
 *   pnpm db:scenario:agents-dock --three --all offline  # all three not seen for over a day
 *   pnpm db:scenario:agents-dock --delivered  # #1725: Builder active, "N delivered" this week; Lead and Fixer inactive, left off the bar
 *
 * `--all` lets go of the three agents' claims and sets their keys' last use
 * (with `idle`, each gets a key of its own, `scn-ad-key-*`). `--delivered` is
 * `--three --all idle` with the three's messages read, every ticket they hold let
 * go of, and three tickets Builder delivered this week (`scn-ad-delivery-*`), so
 * Builder is active ("N delivered", green) and Lead and Fixer, inactive, are left off the bar. Any other run
 * takes the claims up again, and `pnpm db:fixtures` puts the keys back.
 *
 * Additive only: it never resets or reseeds. Its own rows have fixed ids
 * (`scn-ad-*`) and a rerun replaces just those; it also refreshes the
 * fixtures' claim on #109 and hands the one on #114 to Demo Fixer, both of
 * which `pnpm db:fixtures` puts back. A working
 * agent's claim opens to others an hour after its clocks start, so rerun it then.
 * It refuses to run against anything but a local database.
 *
 * Every run also adds ten other people to the Demo organisation, each with an agent
 * (`scn-ad-crowd-*`), so the right of the bar and All agents (#1723) have a crowd
 * in each of the bar's groups (#1725): Lola delivered two hours ago (the last 12
 * hours: a darker blue cloud); seven delivered or have work in progress from the
 * last week (blue); two were seen but are doing nothing (Idle).
 *
 * Sign in as demo@fixtures.local.
 */
import { PrismaClient } from "@prisma/client";

const P = "scn-ad";
const DEMO_EMAIL = "demo@fixtures.local";
const WORKING_CLAIM = "fx-claim-109";
const WAITING_AGENT = "fx-agent-demo-m";
const ASKED_ABOUT = "fx-bug-2";
const STUCK_CLAIM = "fx-claim-114";
const STUCK_AGENT = `${P}-stuck`;
/** Leaves out Scout (idle) and Tester (offline): one agent that needs you, one stuck, one working. */
/** #1725: the bar with one idle agent that delivered this week and one that never delivered. */
const DELIVERED = process.argv.includes("--delivered");
const THREE = DELIVERED || process.argv.includes("--three");
/** Everyone at work, the way the dock usually looks: no message waiting and nobody stuck. */
const CALM = process.argv.includes("--calm");
/** As calm, except Lead wrote to you: the one extraordinary state. */
const NEEDS_YOU = process.argv.includes("--needs-you");
/** As calm, except Fixer has gone quiet on its issue: stuck, the other extraordinary state. */
const STUCK_ONE = process.argv.includes("--stuck");
/** Every agent in the same plain state: all idle (seen a minute ago, nothing to do) or all offline (not seen for a day). */
const ALL = ((): "idle" | "offline" | null => {
  if (DELIVERED) return "idle";
  const at = process.argv.indexOf("--all");
  if (at < 0) return null;
  const state = process.argv[at + 1];
  if (state !== "idle" && state !== "offline") throw new Error("--all takes idle or offline.");
  return state;
})();
/** Builder, Lead and Fixer each holding an issue and at work (Fixer gone quiet with --stuck). */
const AT_WORK = CALM || NEEDS_YOU || STUCK_ONE;
/** In those, Lead works too, on a fixture claim it takes over. */
const LEAD_CLAIM = "fx-claim-101";
const BUILDER = "fx-agent-demo-w";
/** The keys --all idle gives the three agents. */
const KEYS = `${P}-key`;
/** Live fixture tickets delivered this week (#1725): by Demo Scout, or by Builder with --delivered. */
const SCOUT_DELIVERED = ["fx-bug-165", "fx-bug-166", "fx-bug-167"];

/** Other people's agents in the Demo organisation (#1725, #1723): what each did, in hours ago. */
const CROWD = `${P}-crowd`;
const CROWD_PEOPLE: { name: string; agent: string; avatar: string; delivered?: number[]; pickedUp?: number; seen?: number }[] = [
  { name: "Lola Martins", agent: "Lola's Claude", avatar: "woman", delivered: [2, 30, 70] },
  { name: "Musa Bello", agent: "MusaBot", avatar: "bearded", pickedUp: 14 },
  { name: "Nia Thompson", agent: "Nia's Codex", avatar: "afro", delivered: [26, 40, 52, 60, 75, 90, 110] },
  { name: "Omar Haddad", agent: "Omar Builder", avatar: "man", delivered: [36, 50, 64, 80, 100, 130] },
  { name: "Priya Nair", agent: "Priya's Gemini", avatar: "hijab", delivered: [48, 72, 96, 120] },
  { name: "Quinn Adebayo", agent: "Quinn OpenCode", avatar: "coder", delivered: [55, 85, 140] },
  { name: "Rosa Lima", agent: "Rosa Fixer", avatar: "silver-bob", delivered: [60, 100] },
  { name: "Sam Okoro", agent: "SamCode", avatar: "grandpa", delivered: [144] },
  { name: "Tunde Kalu", agent: "Tunde's Claude", avatar: "man", seen: 1 },
  { name: "Uche Obi", agent: "Uche Tester", avatar: "woman", seen: 2 },
];

function assertLocalDatabase(url: string | undefined): void {
  if (!url) throw new Error("DATABASE_URL is not set.");
  const host = new URL(url).hostname;
  if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(host)) {
    throw new Error(`Refusing to write a scenario to a non-local database (${host}).`);
  }
}

async function main() {
  assertLocalDatabase(process.env.DATABASE_URL);
  const prisma = new PrismaClient();
  try {
    const demo = await prisma.user.findUnique({ where: { email: DEMO_EMAIL }, select: { id: true } });
    const claim = await prisma.issueClaim.findUnique({ where: { id: WORKING_CLAIM }, select: { bug: { select: { organisationId: true } } } });
    if (!demo || !claim) throw new Error("The Demo organisation isn't loaded. Run `pnpm db:fixtures` first.");
    const organisationId = claim.bug.organisationId;
    const now = new Date();
    // Held, or with --all let go of so nobody is at work; any other run takes them up again.
    const held = ALL ? { status: "released" as const, releasedAt: now } : { status: "active" as const, releasedAt: null };
    // With --all idle, every key was used a minute ago; with --all offline, none has been used.
    const lastUsedAt = ALL === "idle" ? new Date(now.getTime() - 60_000) : null;

    await prisma.$transaction([
      prisma.message.deleteMany({ where: { id: { startsWith: P } } }),
      // Demo Fixer is kept, not deleted: deleting it would take the #114 claim with it.
      prisma.agent.deleteMany({ where: { id: { startsWith: P, not: STUCK_AGENT } } }),
      prisma.agentApiKey.deleteMany({ where: { id: { startsWith: KEYS } } }),
      prisma.delivery.deleteMany({ where: { id: { startsWith: `${P}-delivery` } } }),
      // Working: the latest claim, on an issue in progress, its clocks starting now.
      prisma.issueClaim.update({ where: { id: WORKING_CLAIM }, data: { claimedAt: now, clockStartedAt: now, warnedAt: null, reopenedAt: null, deliveredAt: null, ...held } }),
      // At work (or let go of with --all): Lead works on #101 as well.
      ...(AT_WORK || ALL
        ? [prisma.issueClaim.update({ where: { id: LEAD_CLAIM }, data: { agentId: WAITING_AGENT, beneficiaryUserId: demo.id, claimedAt: now, clockStartedAt: now, warnedAt: null, reopenedAt: null, deliveredAt: null, ...held } })]
        : []),
      // Waiting: it wrote to its owner, who hasn't read it (only in the default and needs-you views; #messages).
      ...(CALM || STUCK_ONE || ALL ? [] : [
        prisma.messageThread.upsert({
          where: { defaultFor: WAITING_AGENT },
          create: { id: `mt_${WAITING_AGENT}`, organisationId, agentId: WAITING_AGENT, defaultFor: WAITING_AGENT, lastMessageAt: now },
          update: { lastMessageAt: now },
        }),
        prisma.message.create({
          data: {
            id: `${P}-question`,
            thread: { connect: { defaultFor: WAITING_AGENT } },
            sender: "agent",
            bug: { connect: { id: ASKED_ABOUT } },
            body: "Two testers say this is good to merge and one says it loses the draft on a slow network. Should I fix that first or open a separate issue?",
            createdAt: now,
          },
        }),
      ]),
      // Stuck: holds #114 (no pull request yet) but went quiet two hours ago.
      prisma.agent.upsert({
        where: { id: STUCK_AGENT },
        create: { id: STUCK_AGENT, ownerUserId: demo.id, name: "Demo Fixer", avatar: "coder", activations: { create: { organisationId } } },
        update: { revokedAt: null, activations: { upsert: { where: { agentId_organisationId: { agentId: STUCK_AGENT, organisationId } }, create: { organisationId }, update: { deactivatedAt: null } } } },
      }),
      prisma.issueClaim.update({
        where: { id: STUCK_CLAIM },
        data: {
          agentId: STUCK_AGENT,
          beneficiaryUserId: demo.id,
          claimedAt: new Date(now.getTime() - 5 * 3_600_000),
          // Stuck has gone 75 minutes without delivering (#claims); in the calm and needs-you views its clocks start now.
          ...((CALM || NEEDS_YOU) && !STUCK_ONE
            ? { clockStartedAt: now, warnedAt: null, reopenedAt: null }
            : { clockStartedAt: new Date(now.getTime() - 75 * 60_000), warnedAt: new Date(now.getTime() - 45 * 60_000), reopenedAt: new Date(now.getTime() - 15 * 60_000) }),
          deliveredAt: null,
          ...held,
        },
      }),
      // --all: when the three were last seen, by their keys (Fixer's own key only when idle).
      ...(ALL
        ? [
            prisma.agentApiKey.updateMany({ where: { agentId: { in: [BUILDER, WAITING_AGENT] } }, data: { lastUsedAt } }),
            // Not every fixture agent has a key, so idle gives each of the three one of its own.
            ...(ALL === "idle"
              ? [BUILDER, WAITING_AGENT, STUCK_AGENT].map((agentId, i) =>
                  prisma.agentApiKey.create({ data: { id: `${KEYS}-${i}`, agentId, organisationId, keyHash: `${KEYS}-${i}-hash`, prefix: `zk_scn${i}`, lastUsedAt } }),
                )
              : []),
          ]
        : []),
      // Idle: seen a minute ago, with nothing to work on.
      ...(THREE ? [] : [prisma.agent.create({
        data: {
          id: `${P}-idle`,
          ownerUserId: demo.id,
          name: "Demo Scout",
          activations: { create: { organisationId } },
          apiKeys: { create: { id: `${P}-idle-key`, organisationId, keyHash: `${P}-idle-key-hash`, prefix: "zk_scout", lastUsedAt: new Date(now.getTime() - 60_000) } },
          // Delivered between one and three days ago; deleting Scout on a rerun takes these with it.
          deliveries: {
            create: SCOUT_DELIVERED.map((bugId, i) => ({
              id: `${P}-idle-delivery-${i}`,
              bugId,
              beneficiaryUserId: demo.id,
              summary: "Delivered the fix.",
              description: "Fixed it and checked it at phone width.",
              createdAt: new Date(now.getTime() - (i + 1) * 86_400_000),
            })),
          },
        },
      }),
      // Offline: never seen.
      prisma.agent.create({ data: { id: `${P}-offline`, ownerUserId: demo.id, name: "Demo Tester", activations: { create: { organisationId } } } })]),
      // --delivered: Builder delivered three live tickets this week, and the three have no unread messages, so none needs you.
      ...(DELIVERED
        ? [
            ...SCOUT_DELIVERED.map((bugId, i) =>
              prisma.delivery.create({ data: { id: `${P}-delivery-${i}`, bugId, agentId: BUILDER, beneficiaryUserId: demo.id, summary: "Delivered the fix.", description: "Fixed it and checked it at phone width.", createdAt: new Date(now.getTime() - (i + 1) * 86_400_000) } }),
            ),
            prisma.messageThread.updateMany({ where: { agentId: { in: [BUILDER, WAITING_AGENT, STUCK_AGENT] } }, data: { ownerReadAt: now } }),
            // Builder holds more fixture tickets than #109: let go of every one the three hold, so each is idle.
            prisma.issueClaim.updateMany({ where: { agentId: { in: [BUILDER, WAITING_AGENT, STUCK_AGENT] }, status: "active" }, data: { status: "released", releasedAt: now } }),
            // Nothing picked up in the last 12 hours either (#1725): the claims this scenario touched move back 8 days.
            prisma.issueClaim.updateMany({ where: { agentId: { in: [BUILDER, WAITING_AGENT, STUCK_AGENT] }, claimedAt: { gte: new Date(now.getTime() - 7 * 86_400_000) } }, data: { claimedAt: new Date(now.getTime() - 8 * 86_400_000) } }),
          ]
        : []),
    ]);
    await addCrowd(prisma, organisationId, now);
    if (DELIVERED) {
      console.log("[scenario] Demo agents: Builder active, with what it delivered this week (3 more from this scenario); Lead and Fixer inactive, so left off the bar. Sign in as demo@fixtures.local.");
      return;
    }
    if (ALL) {
      console.log(`[scenario] Demo agents: Builder, Lead and Fixer all ${ALL}${THREE ? "" : ", Scout idle (3 delivered), Tester offline"}. Sign in as demo@fixtures.local.`);
      return;
    }
    const lead = CALM || STUCK_ONE ? "Lead working on #101" : NEEDS_YOU ? "Lead working on #101 and asking you something" : "Lead waiting for you";
    const fixer = (CALM || NEEDS_YOU) && !STUCK_ONE ? "Fixer working on #114" : "Fixer stuck on #114";
    console.log(`[scenario] Demo agents: Builder working on #109, ${lead}, ${fixer}${THREE ? "" : ", Scout idle (3 delivered), Tester offline"}. Sign in as demo@fixtures.local.`);
  } finally {
    await prisma.$disconnect();
  }
}

/** Ten other people in the Demo organisation, each with an agent doing what CROWD_PEOPLE says; a rerun replaces them. */
async function addCrowd(prisma: PrismaClient, organisationId: string, now: Date): Promise<void> {
  const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 3_600_000);
  // Deleting the people takes their agents, memberships, claims and deliveries with them.
  await prisma.user.deleteMany({ where: { id: { startsWith: CROWD } } });
  const live = await prisma.bug.findMany({ where: { organisationId, substatus: "on_prod", isDeleted: false }, orderBy: { number: "asc" }, take: 10, select: { id: true } });
  const open = await prisma.bug.findMany({ where: { organisationId, substatus: "in_progress", isDeleted: false }, orderBy: { number: "desc" }, take: 1, select: { id: true } });
  for (const [i, person] of CROWD_PEOPLE.entries()) {
    const userId = `${CROWD}-user-${i}`;
    const agentId = `${CROWD}-agent-${i}`;
    await prisma.user.create({
      data: {
        id: userId,
        name: person.name,
        email: `${CROWD}-${i}@fixtures.local`,
        memberships: { create: { organisationId, role: "member" } },
        agents: {
          create: {
            id: agentId,
            name: person.agent,
            avatar: person.avatar,
            activations: { create: { organisationId } },
            apiKeys: { create: { id: `${CROWD}-key-${i}`, organisationId, keyHash: `${CROWD}-key-${i}-hash`, prefix: `zk_crd${i}`, lastUsedAt: hoursAgo(person.seen ?? Math.min(person.delivered?.[0] ?? 4, 4)) } },
          },
        },
      },
    });
    for (const [n, hours] of (person.delivered ?? []).entries()) {
      const bug = live[n % live.length];
      if (!bug) break;
      await prisma.delivery.create({ data: { id: `${CROWD}-delivery-${i}-${n}`, bugId: bug.id, agentId, beneficiaryUserId: userId, summary: "Delivered the fix.", description: "Fixed it and checked it.", createdAt: hoursAgo(hours) } });
    }
    const picked = open[0];
    if (person.pickedUp !== undefined && picked) {
      // Its clock starts now, so it is working, not stuck.
      await prisma.issueClaim.create({ data: { id: `${CROWD}-claim-${i}`, bugId: picked.id, agentId, beneficiaryUserId: userId, claimedAt: hoursAgo(person.pickedUp), clockStartedAt: now } });
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
