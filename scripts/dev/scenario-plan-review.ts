/** pnpm db:scenario:plan-review. Only adds missing samples. Reruns keep reviews and approvals. */
import { chromium } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const owner = "fx-user-demo";
const samples = [
  {
    key: "choose", title: "Use an existing agent on a new computer",
    context: "An owner with all five slots in use wants to sign in on a new computer without deleting an agent.",
    summary: "Let people choose an agent they already own. Show which computer and project will be connected before they confirm.",
    details: "## What to review\n\nCheck whether the agent list makes it clear that a full account can still connect. On the second screen, check what happens to other devices.\n\n## Steps\n\n1. Show eligible agents and recent activity.\n2. Confirm the destination and computer.\n3. Keep the existing agent’s work and history.",
    images: ["choose", "confirm"],
  },
  {
    key: "revised", title: "Explain the five-agent limit during sign-in",
    context: "The first design made the account look blocked. The revised screen explains how to continue.",
    summary: "Show that existing agents can still connect when every slot is full. Include the last device for each agent so it is easier to choose.",
    details: "## What changed\n\nThe full-account message now sits above the list. The earlier screenshot and its feedback remain in plan history.",
    images: ["revised"],
  },
  {
    key: "text", title: "Keep sign-in retries from creating duplicate records",
    context: "People who retry after an interruption should have one connection.",
    summary: "Reuse a pending request when the same computer retries. Keep separate requests for different computers.",
    details: "## Verification\n\nSend the same request twice, then try from another computer. Expect two independent connections in total.",
    images: [],
  },
];

async function capture() {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({ viewport: { width: 940, height: 700 }, deviceScaleFactor: 1.5 });
    const url = pathToFileURL(resolve("scripts/dev/plan-review.html")).href;
    const screens = new Map<string, Uint8Array<ArrayBuffer>>();
    for (const screen of ["choose", "confirm", "revised"]) {
      await page.goto(url + (screen === "choose" ? "" : "#" + screen));
      await page.locator("#" + screen).waitFor();
      screens.set(screen, new Uint8Array(await page.screenshot({ fullPage: true })));
    }
    return screens;
  } finally {
    await browser.close();
  }
}

async function main() {
  const url = new URL(process.env.DATABASE_URL ?? "");
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) throw new Error("Local databases only.");
  const db = new PrismaClient();
  try {
    const project = await db.project.findFirstOrThrow({
      where: { slug: "demo", organisation: { slug: "demo" } }, select: { id: true, organisationId: true },
    });
    await db.user.findFirstOrThrow({ where: { id: owner, email: "demo@fixtures.local" } });
    const screens = await capture();
    for (const sample of samples) {
      const prefix = "scn-plan-review-" + sample.key;
      const planId = prefix + "-plan";
      const result = await db.$transaction(async tx => {
        const previous = await tx.ticketPlan.findUnique({ where: { id: planId }, select: { shareToken: true, bug: { select: { number: true } } } });
        if (previous) return previous;
        const bug = await tx.bug.create({
          data: { id: prefix, projectId: project.id, organisationId: project.organisationId, reporterId: owner,
            beneficiaryUserId: owner, title: sample.title, summary: sample.summary, description: sample.context, vettedAt: new Date() },
          select: { number: true },
        });
        const { shareToken } = await tx.ticketPlan.create({
          data: { id: planId, bugId: prefix, authorId: owner, context: sample.context, isPublic: true },
          select: { shareToken: true },
        });
        const revision = sample.key === "revised";
        const versions = revision ? [samples[0], sample] : [sample];
        for (const [v, source] of versions.entries()) {
          const versionId = planId + "-v" + (v + 1);
          await tx.ticketPlanVersion.create({ data: {
            id: versionId, planId, number: v + 1, authorId: owner, body: "## Summary\n\n" + source.summary + "\n\n" + source.details,
          } });
          for (const [i, screen] of source.images.entries()) {
            const data = screens.get(screen)!;
            const filename = screen === "confirm" ? "Confirm device.png" : screen === "choose" ? "Choose an agent.png" : "Agent list v2.png";
            const attachmentId = versionId + "-" + screen;
            await tx.attachment.create({ data: { id: attachmentId, bugId: prefix, uploaderId: owner, filename, contentType: "image/png", data, size: data.length } });
            const design = await tx.ticketPlanDesign.create({ data: { versionId, attachmentId, createdAt: new Date(Date.now() + i) } });
            if (screen === "choose") {
              await tx.ticketPlanSuggestion.create({ data: {
                planId, designId: design.id, guestName: "Dara", body: "Can we explain here that I can still connect even though all five slots are full?",
                arrows: [{ x1: 0.88, y1: 0.22, x2: 0.78, y2: 0.335 }],
              } });
            }
            if (screen === "confirm") await tx.ticketPlanSuggestion.create({ data: {
              planId, designId: design.id, guestName: "Kofi", body: "Keeping the other devices connected is important. I like seeing that before I confirm.",
            } });
          }
        }
        return { shareToken, bug };
      });
      console.log(sample.key, "http://localhost:3001/plan/" + result.shareToken, "http://localhost:3001/demo/demo/" + result.bug.number);
    }
  } finally {
    await db.$disconnect();
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
