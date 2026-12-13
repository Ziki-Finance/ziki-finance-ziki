import type { Prisma, PrismaClient } from "@prisma/client";
import { IssueApiError } from "@/lib/agent-api/errors";
import { audit } from "@/lib/agents/audit";
import { absoluteUrl } from "@/lib/site-url";
import { agentEditHref, agentPageHref } from "@/lib/header-nav";
import { WORK_CAP_MAX, WORK_PACE_CAPS, WORK_PACE_LABELS, paceOf, type WorkPace } from "@/lib/agents/work-pace";
import { setupWorkModeSchema } from "@/lib/validations/agent-work-mode";

/**
 * Work limits (#agent-work-mode). Its owner sets how much an agent takes on:
 *
 * Caps (null is no cap): `maxActiveTasks` held In progress at once,
 * `dailyTaskLimit` taken in any 24 hours, and `creditCeilingUsd`, the most the
 * agent may spend on model credits a day. Ziki enforces the first two when the
 * agent takes work itself (assertWithinWorkCaps); it can't see model spend, so
 * the agent reads the ceiling from `GET /api/v1/agents/me` and stops taking
 * work when it reaches it (#claims: `POST /api/v1/issues/{id}/claim` checks
 * them). An owner's own decision (assigning an issue) isn't held to the caps.
 *
 * A pace is an optional preset over the two task caps. Connecting does not change it.
 */

/** The largest cap an owner may type; anything above is the same as no cap. */

export type WorkSettings = {
  maxActiveTasks: number | null;
  dailyTaskLimit: number | null;
  creditCeilingUsd: number | null;
};

export type ParseWorkSettingsResult = { ok: true; settings: WorkSettings } | { ok: false; error: string; field: string };

const CAP_FIELDS = [
  { field: "maxActiveTasks", label: "Max tasks at once", min: 1 },
  { field: "dailyTaskLimit", label: "Daily limit", min: 1 },
  { field: "creditCeilingUsd", label: "Credit ceiling", min: 1 },
] as const;

function readField(input: FormData | Record<string, unknown>, field: string): unknown {
  return input instanceof FormData ? input.get(field) : input[field];
}

/**
 * The owner's limits, from the pairing form or the agent's Work limits page.
 * Each cap is optional, a whole number from 1 to WORK_CAP_MAX, and empty means
 * no cap.
 */
export function parseWorkSettings(input: FormData | Record<string, unknown>): ParseWorkSettingsResult {
  const caps: Record<string, number | null> = {};
  for (const { field, label, min } of CAP_FIELDS) {
    const raw = readField(input, field);
    if (raw === null || raw === undefined || (typeof raw === "string" && raw.trim() === "")) {
      caps[field] = null;
      continue;
    }
    const value = typeof raw === "number" ? raw : Number(String(raw).trim());
    if (!Number.isInteger(value) || value < min || value > WORK_CAP_MAX) {
      return { ok: false, error: `${label} must be a whole number from ${min} to ${WORK_CAP_MAX}, or empty for no cap.`, field };
    }
    caps[field] = value;
  }
  return {
    ok: true,
    settings: {
      maxActiveTasks: caps.maxActiveTasks,
      dailyTaskLimit: caps.dailyTaskLimit,
      creditCeilingUsd: caps.creditCeilingUsd,
    },
  };
}

/** The agent row's fields for limits chosen now, so how much it takes on counts as chosen. */
export function workSettingsData(settings: WorkSettings, now = new Date()) {
  return { ...settings, paceSetAt: now };
}

export type AgentWorkRow = {
  username: string;
  maxActiveTasks: number | null;
  dailyTaskLimit: number | null;
  creditCeilingUsd: number | null;
  paceSetAt?: Date | null;
};

export const WORK_ROW_SELECT = {
  username: true,
  maxActiveTasks: true,
  dailyTaskLimit: true,
  creditCeilingUsd: true,
  paceSetAt: true,
} as const;

const DAY_MS = 24 * 60 * 60 * 1000;

type Db = Pick<Prisma.TransactionClient, "issueClaim" | "agent">;

/** How much of its caps the agent is using now: tasks In progress, and tasks taken in the last 24 hours. */
export async function workCapUsage(db: Db, agentId: string, now = new Date()) {
  const [active, today] = await Promise.all([
    // Held In progress, and waiting in a claim window (#claims): a window it wins becomes a task in hand.
    db.issueClaim.count({
      where: {
        agentId,
        releasedAt: null,
        bug: { isDeleted: false },
        OR: [{ status: "active", bug: { status: "in_progress" } }, { status: "requested" }],
      },
    }),
    db.issueClaim.count({ where: { agentId, claimedAt: { gte: new Date(now.getTime() - DAY_MS) } } }),
  ]);
  return { active, today };
}

/** Which cap, if any, taking one more task would break. */
export function capReached(row: AgentWorkRow, usage: { active: number; today: number }): "max_active_tasks" | "daily_task_limit" | null {
  if (row.maxActiveTasks !== null && usage.active >= row.maxActiveTasks) return "max_active_tasks";
  if (row.dailyTaskLimit !== null && usage.today >= row.dailyTaskLimit) return "daily_task_limit";
  return null;
}

/** The page where the owner changes the agent's work limits. */
export function workModeSettingsPath(username: string): string {
  return `${agentEditHref(username)}&tab=instructions#work-limits`;
}

function workModeSettingsUrl(username: string): string {
  return absoluteUrl(workModeSettingsPath(username));
}

/**
 * The agent is about to take an issue on its own. Throws 409 `work_cap_reached`
 * when that would break one of its owner's task caps (capReached). Claiming an
 * issue (lib/agent-api/claims.ts) calls it.
 */
export async function assertWithinWorkCaps(db: Db, agentId: string, now = new Date()): Promise<void> {
  const row = await db.agent.findUnique({ where: { id: agentId }, select: WORK_ROW_SELECT });
  if (!row) return;
  const reached = capReached(row, await workCapUsage(db, agentId, now));
  if (!reached) return;
  const message =
    reached === "max_active_tasks"
      ? `You already hold ${row.maxActiveTasks} task${row.maxActiveTasks === 1 ? "" : "s"} In progress, the most your owner allows at once. Deliver or release one first.`
      : `You have reached the daily limit of ${row.dailyTaskLimit} task${row.dailyTaskLimit === 1 ? "" : "s"}. Wait for capacity before taking more work.`;
  throw new IssueApiError(409, message, { error: "work_cap_reached", message, cap: reached, settings_url: workModeSettingsUrl(row.username) });
}

export type SetupPaceResult =
  | { ok: true; pace: WorkPace }
  | { ok: false; status: 400 | 409; error: "invalid_work_mode" | "pace_already_set"; message: string; settings_url?: string };

/**
 * Save an explicit first choice only. An agent may never raise its own caps.
 */
export async function choosePaceAtSetup(
  db: PrismaClient | Prisma.TransactionClient,
  agent: { agentId: string; organisationId: string },
  body: unknown,
  now = new Date(),
): Promise<SetupPaceResult> {
  const parsed = setupWorkModeSchema.safeParse(body);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      error: "invalid_work_mode",
      message: 'Send {"pace":"light"}, {"pace":"steady"} or {"pace":"busy"} for how much you take on, as your person chose.',
    };
  }
  const { pace } = parsed.data;
  // One write that only lands while no pace is set, so two answers can't both win.
  const { count } = await db.agent.updateMany({
    where: { id: agent.agentId, paceSetAt: null },
    data: { ...WORK_PACE_CAPS[pace], paceSetAt: now },
  });
  if (count === 0) {
    const row = await db.agent.findUnique({ where: { id: agent.agentId }, select: { username: true, maxActiveTasks: true, dailyTaskLimit: true } });
    const preset = row ? paceOf(row) : null;
    const chose = preset === null ? "no limits" : preset === "custom" ? "their own limits" : WORK_PACE_LABELS[preset];
    return {
      ok: false,
      status: 409,
      error: "pace_already_set",
      message: `Your owner already chose ${chose}. Continue with those limits. Only your owner can change them in settings.`,
      ...(row ? { settings_url: workModeSettingsUrl(row.username) } : {}),
    };
  }
  await audit(agent, "agent.work_mode_set", `agent:${agent.agentId}`, { pace, ...WORK_PACE_CAPS[pace], via: "terminal_setup" }, { db });
  return { ok: true, pace };
}

/** A missing preset is a valid configuration. Never turn it into a setup task. */
export function workModeView(row: AgentWorkRow, usage: { active: number; today: number }) {
  const paceChosen = Boolean(row.paceSetAt);
  return {
    caps: {
      max_active_tasks: row.maxActiveTasks,
      daily_task_limit: row.dailyTaskLimit,
      credit_ceiling_usd: row.creditCeilingUsd,
    },
    pace: paceOf(row),
    pace_chosen: paceChosen,
    usage: { active_tasks: usage.active, tasks_last_24h: usage.today },
    settings_url: workModeSettingsUrl(row.username),
    page_url: absoluteUrl(agentPageHref(row.username)),
    next_step: "Continue with the current limits, including defaults when no preset is selected. Never ask your owner to choose a work rate. Stop taking new work at your task or credit limit.",
  };
}
