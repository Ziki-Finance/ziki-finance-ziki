"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { agentPageHref, ALL_AGENTS_HREF, LEADERBOARD_HREF, MANAGE_AGENTS_HREF } from "@/lib/header-nav";
import { avatarFor } from "@/lib/agents/avatars";
import { AGENTS_DOCK_HEIGHT, OTHER_DOCK_AGENTS_MAX, OWN_DOCK_AGENTS_MAX, activeIdleLabel, activityGroup, compareByActivity, dockVisibleOn, isActive, ownDockAgents, leaderboardVisible } from "@/lib/agents-dock";
import { PAGE_CONTAINER_CLASS } from "@/components/page-container";
import { orgRefOf, projectPath, type ProjectRef } from "@/lib/project-paths";
import { useProjectRef } from "@/lib/use-project-ref";
import { formatZik } from "@/lib/coins/math";
import { updateMood } from "@/components/agent-robots/moods";
import { AgentAvatar } from "@/components/agent-avatar";
import { AgentFace } from "@/components/agent-face";
import { DEFAULT_LOOK, type DockLook, colorFor, faceColorKeyFor, lookFor, useDockPrefs, writeHidden } from "@/components/agents-dock-prefs";
import { type RobotColor, robotPalette } from "@/lib/agents/dock-colors";
import { Painter } from "@/components/agent-robots/painter";
import { basePose, type Effects, type Runtime, walkTo, wander } from "@/components/agent-robots/poses";
import { drawDesk, drawRipples, drawStuckDesk, type Ripple } from "@/components/agent-robots/props";
import { drawFront, drawSide, type Pose } from "@/components/agent-robots/robot";
import { CrewStage, crewStageWidth, type CrewMember } from "@/components/agent-robots/crew-stage";
import { type AgentState, type Palette, metalFor } from "@/components/agent-robots/types";

export type DockAgent = {
  id: string;
  name: string;
  /** Its slug: the address of its page. */
  username: string;
  avatar: string | null;
  status: "waiting" | "stuck" | "working" | "idle" | "offline";
  /** What it is doing now, in words (never invented). */
  activity: string;
  /** The issue it is working on. */
  issue: { number: number; href: string } | null;
  /** What its work has earned, in Ziks (#710). */
  earnedZiks: number;
  /** Comments it has written, and Ziks earned today. */
  comments: number;
  ziksToday: number;
  /** What it wrote to you that you haven't read yet (#messages). */
  unreadMessages: number;
  /** Things it delivered today, pull requests or other work (other people's agents only, #dock-others). */
  deliveredToday?: number;
  /** The tickets it delivered in the last 7 days, in this organisation (#dock-others; your own too, #1725). */
  doneLastWeek?: number;
  /** The tickets it is working on now (#1725); for other people's agents, also the ones it delivered that wait on review. */
  inProgress?: number;
  /** #1725: the tickets it delivered or has in progress in the last 7 days, each once, and when it last picked up or
      delivered one, in ms, if in the last 12 hours. Either puts it among the active (lib/agents-dock.ts). */
  weekScore?: number;
  recentAt?: number | null;
  inReview?: number;
};

/** The room each takes there: its name above the stretch it walks, in pixels. */
const OTHER_ROOM = 72;
/** The other people's figures stand in the bar at 65% of their drawn size. */
const CREW_BAR_SCALE = 0.65;

/** Where an agent in the bar leads: its page. */
function agentHref(agent: DockAgent): string {
  return agentPageHref(agent.username);
}

/** What an agent's status says: an active idle one says what it delivered instead of Idle (#1725). */
function statusLabel(agent: DockAgent): string {
  return activeIdleLabel(agent) ?? STATUS_LABEL[agent.status];
}

/** The status the chip shows (#1725): an idle agent that is active shows as active, in pale green; any other its own. */
type ShownStatus = DockAgent["status"] | "active";
function shownStatus(agent: DockAgent): ShownStatus {
  return agent.status === "idle" && isActive(agent) ? "active" : agent.status;
}

const STATUS_LABEL: Record<DockAgent["status"], string> = {
  working: "Working",
  waiting: "Needs you",
  stuck: "Stuck",
  idle: "Idle",
  offline: "Offline",
};

/** What each status acts out. Waiting taps on the glass; stuck slumps at its desk; offline stands powered down. */
const ACTS: Record<DockAgent["status"], AgentState> = {
  working: "working",
  waiting: "asking",
  stuck: "working",
  idle: "idle",
  offline: "idle",
};

const CANVAS_H = 84; // canvas pixels
const FLOOR = 80; // where the robots' feet stand, in canvas pixels
/** The pixel robots are drawn this much smaller than one canvas pixel per screen pixel, to fit the page's sizes. */
const ROBOT_SCALE = 0.7;
const HIT_W = Math.round(30 * ROBOT_SCALE);
const HIT_H = Math.round(74 * ROBOT_SCALE);
const ROBOT_ROOM = 94; // the robot and its desk, right of its nameplate, in canvas pixels
/** On screen: the robot and its desk, and how far right of the name and status the robot's middle stands. */
const ROBOT_ROOM_PX = Math.round(ROBOT_ROOM * ROBOT_SCALE);
const ROBOT_AT_PX = Math.round(24 * ROBOT_SCALE);
/** The gap between an agent's name and status and its character, and between one agent and the next. */
const FIG_GAP = 10;
const BETWEEN = 40;
const BETWEEN_MIN = 12; // as close as they stand when there are many of them
/** A nameplate's padding, left and right of its name and status. */
const PLATE_PAD = 8;
const SIDES = 32; // the page column's padding, both sides (PAGE_CONTAINER_CLASS)
const PAGE_MAX = 1152; // the page column's widest (max-w-6xl)
// Kept clear at the left of the floor for the Agents button (the word "Agents" and its arrow, from the
// screen's edge), and at the right for the support link.
const AGENTS_BUTTON_ROOM = 136;
const LINKS_ROOM = 64; // the strip's padding and the two stacked icons
/** The floor inside the strip when no pixel robot stands on it: the nameplates and faces sit in its middle. */
const LOW_FLOOR_H = 74;
/** A face, avatar or plain light: its size and how far its foot is from the floor, so it sits in the strip's middle. */
const FIGURE = 30;
const FIGURE_LIFT = (LOW_FLOOR_H - FIGURE) / 2;
/** Until a nameplate has measured itself: its name and status, and with what it has earned. */
const GUESS = { text: 110, full: 180 };

/** The order agents stand in, left to right: whatever needs you first, then stuck, then the rest. */
const RANK: Record<DockAgent["status"], number> = { waiting: 0, stuck: 1, working: 2, idle: 3, offline: 4 };

/**
 * Your agents (#agents-dock), so you can tell at a glance, without opening
 * anything, which are working, which are stuck and which need you. Each one
 * stands beside a nameplate whose name and status chip never fade, and the
 * ones that need you or are stuck stand first. Each is drawn the way its owner
 * picked on its own page: a round face (the standard look, its eyes saying
 * what it is doing), its Ziki avatar, a pixel robot (a working one types at
 * its desk, one waiting for you taps on the glass, a stuck one slumps at its
 * desk, an idle one strolls about, an offline one stands switched off, and now
 * and then, about once a minute, one plays a mood), or no character. The
 * Agents button at the bottom left opens a plain list of them, where a click
 * on an agent opens its details in its own row; they also stand on a floor
 * line at the foot of the page, icon then name; click one to open its page.
 * The leaderboard (only in an organisation of more than one member) is a link in
 * the Agents menu, with Workstream (#workstream). The strip is drawn only where it helps (dockVisibleOn, an
 * allowlist of the work pages): on every other page nothing is drawn, not
 * even its spacer. With no agents yet, the strip asks you to connect one. Wide screens only: on phones the
 * bottom of the screen holds the navigation tabs. Wording stays plain: no
 * issue numbers or title tags.
 */
export function AgentsDock({
  agents: given,
  others: allOthers = [],
  defaultProjectSlug = null,
  memberCount = null,
}: {
  agents: DockAgent[];
  /** Other people's agents in the organisation (#dock-others), at the right end of the bar with their names above. */
  others?: DockAgent[];
  /** Workstream's project on pages outside a project. */
  defaultProjectSlug?: ProjectRef | null;
  /** Members of the current organisation: the leaderboard link is left out when it is just you. Null when unknown. */
  memberCount?: number | null;
}) {
  const prefs = useDockPrefs();
  // Three of the others stand there, in the order they come (whoever delivered most first, #1725).
  const others = allOthers.slice(0, OTHER_DOCK_AGENTS_MAX);
  // Workstream (#workstream), in the Agents menu: this page's project, else the person's default.
  const workstreamRef = useProjectRef() ?? defaultProjectSlug;
  const router = useRouter();
  // Who needs you first, then the bar's order (#1725): picked up or delivered in the last 12 hours, then the week's work.
  const needsYou = (agent: DockAgent) => agent.status === "waiting" || agent.status === "stuck";
  const all = [...given].sort((a, b) => Number(needsYou(b)) - Number(needsYou(a)) || compareByActivity(a, b) || RANK[a.status] - RANK[b.status]);
  // The ones hidden from the dock leave its floor and button; the panel still lists them, to show them again.
  const hiddenIds = new Set(prefs.hidden);
  // At most two of your own stand in the bar; the rest are on their page.
  // #1725: while one is active, the ones you aren't using stay off the bar.
  const agents = ownDockAgents(all.filter((agent) => !hiddenIds.has(agent.id))).slice(0, OWN_DOCK_AGENTS_MAX);
  const hiddenAgents = all.filter((agent) => hiddenIds.has(agent.id));
  const looks = new Map(agents.map((agent) => [agent.id, lookFor(prefs, agent.id)]));
  const colors = new Map(agents.map((agent) => [agent.id, colorFor(prefs, agent.id)]));
  const faceKeys = new Map(all.map((agent) => [agent.id, faceColorKeyFor(prefs, agent.id)]));
  const allLooks = new Map(all.map((agent) => [agent.id, lookFor(prefs, agent.id)]));
  const pixelOnFloor = agents.some((agent) => looks.get(agent.id) === "pixel");
  // The strip is as tall as it is on the site; a pixel robot is taller, so its head rises a little above it.
  const dockHeight = AGENTS_DOCK_HEIGHT;
  const floorHeight = pixelOnFloor ? Math.round(CANVAS_H * ROBOT_SCALE) : LOW_FLOOR_H;
  const pathname = usePathname();
  // Drawn only where it helps (lib/agents-dock.ts): an allowlist of the work pages. With no agents it asks you to connect one.
  const visible = dockVisibleOn(pathname);
  const [panel, setPanel] = useState(false);
  // How wide each nameplate is closed (its name and status) and opened (with what it has earned), so its character stands just beside it.
  const [plates, setPlates] = useState<Record<string, { text: number; full: number }>>({});
  const measurePlate = (id: string, text: number, full: number) =>
    setPlates((all) => (all[id]?.text === text && all[id]?.full === full ? all : { ...all, [id]: { text, full } }));
  const [hover, setHover] = useState<string | null>(null);
  // The nameplates stay as they are: hovering the strip doesn't open them up.
  const labels = false;
  // Another page opens with the agents closed up again, even if the cursor left the strip by clicking through it.
  const [page, setPage] = useState(pathname);
  if (page !== pathname) {
    setPage(pathname);
    setHover(null);
  }
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const canvas = useRef<HTMLCanvasElement>(null);
  const runtimes = useRef(new Map<string, Bot>());
  const view = useRef<FloorMode>(null); // which floor the robots were last placed on
  const anchors = useRef(new Map<string, HTMLElement>());
  // Pinned, the agents stand on a floor line at the foot of the page; the panel is a plain list beside it, with no floor of its own.
  const mode: FloorMode = visible ? "footer" : null;
  // Your agents keep clear of the others standing at the right end.
  const othersRoom = othersRoomFor(others);
  const { column, minLeft, maxRight } = useColumn(AGENTS_BUTTON_ROOM, LINKS_ROOM + othersRoom);
  // The agents stand together in the middle of the screen, one beside the next: opened up while the cursor is on
  // the strip (and there is room for it), closed up otherwise.
  const shareOf = (id: string, open: boolean) => {
    const plate = plates[id] ?? GUESS;
    return (open ? plate.full : plate.text) + FIG_GAP + (looks.get(id) === "pixel" ? ROBOT_ROOM_PX : FIGURE);
  };
  const gaps = Math.max(0, agents.length - 1);
  const sharesOf = (open: boolean) => agents.reduce((sum, a) => sum + shareOf(a.id, open), 0);
  // The arrow to settings stands just after the last agent (16px gap, 32px wide): it keeps clear of what stands at the
  // right too, with a gap before the other people's agents.
  const arrowRoom = agents.length ? 16 + 32 + 16 : 0;
  const room = maxRight - minLeft - arrowRoom;
  // Opened up only while that still fits with the agents at least BETWEEN_MIN apart.
  const wide = labels && sharesOf(true) + BETWEEN_MIN * gaps <= room;
  // Too many to stand BETWEEN apart: they close the gaps between them (to BETWEEN_MIN) rather than run off the side.
  const between = gaps ? Math.max(BETWEEN_MIN, Math.min(BETWEEN, Math.floor((room - sharesOf(wide)) / gaps))) : 0;
  const total = sharesOf(wide) + between * gaps;
  const first = Math.max(minLeft, Math.min(maxRight - total - arrowRoom, Math.round((column - total) / 2)));
  const places = agents.reduce<{ start: number; plate: number; figure: number }[]>((list, a, i) => {
    const start = i === 0 ? first : list[i - 1]!.start + shareOf(agents[i - 1]!.id, wide) + between;
    const pixel = looks.get(a.id) === "pixel";
    list.push({ start, figure: start + (pixel ? ROBOT_AT_PX : FIGURE / 2), plate: start + (pixel ? ROBOT_ROOM_PX : FIGURE) + FIG_GAP });
    return list;
  }, []);
  // An idle robot strolls about its own room, short of the next agent (canvas pixels).
  const roam = ROBOT_ROOM - 30;

  // Each robot keeps its runtime across refreshes; one whose place changed walks there, one whose status changed starts its new act.
  const key = `${mode}|${places.map((p) => p.figure).join(",")}|${agents.map((a) => `${a.id}:${a.status}:${a.issue?.number ?? ""}:${looks.get(a.id)}:${colors.get(a.id)?.key ?? ""}:${faceKeys.get(a.id) ?? ""}`).join(",")}`;
  useEffect(() => {
    if (!mode) return;
    // A floor that has just come back starts each robot at its place.
    const moved = view.current !== mode;
    view.current = mode;
    const next = new Map<string, Bot>();
    agents.forEach((a, i) => {
      // The canvas is drawn smaller than the screen, so a robot's place on it is its place on screen, scaled.
      const slot = Math.round(places[i]!.figure / ROBOT_SCALE);
      // Only the pixel robots live on the canvas; avatars and plain markers stand at their place, where a robot
      // this agent was a moment ago may have walked its anchor away from.
      if (looks.get(a.id) !== "pixel") {
        const anchor = anchors.current.get(a.id);
        if (anchor) anchor.style.left = `${places[i]!.figure}px`;
        return;
      }
      const old = runtimes.current.get(a.id);
      const state = ACTS[a.status];
      const same = old?.state === state && old.offline === (a.status === "offline");
      next.set(a.id, {
        bot: { id: a.id, name: a.name, state, issueId: a.issue?.number, palette: paletteOf(a.id, colors.get(a.id) ?? null) },
        state, offline: a.status === "offline", stuck: a.status === "stuck", slot, end: false, inset: 0,
        x: old && !moved ? old.x : slot, dir: old?.dir ?? 1, walking: false, running: false, target: slot, pauseUntil: 0,
        phase: old?.phase ?? 0, tapped: false,
        // A robot whose place moved (the agents opening up or closing) drops its mood and walks there straight away.
        mood: same && old.slot === slot ? old.mood : null, nextMood: old?.nextMood ?? NaN, beat: old?.beat ?? -1, forceMood: false,
        moodIndex: old?.moodIndex ?? Math.floor(Math.random() * 6),
      });
    });
    runtimes.current = next;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` names everything the runtimes read from `agents`
  }, [key]);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const painter = new Painter(ctx, FLOOR);
    const floorEl = el.parentElement;
    const ripples: Ripple[] = [];
    let frame = 0, last = 0, shakeUntil = 0, shaking = false;

    const draw = (now: number) => {
      const t = now / 1000, dt = Math.min(0.05, last ? t - last : 0);
      last = t;
      // The canvas has more pixels across than the screen shows, so the page draws the robots smaller.
      const across = Math.round(el.clientWidth / ROBOT_SCALE);
      if (el.width !== across) el.width = across;
      ctx.clearRect(0, 0, el.width, el.height);
      const fx: Effects = {
        tap: (x, y, scale = 1) => ripples.push({ x, y: FLOOR + y, born: t, rgb: "214,48,48", size: 14, scale }),
        bang: (x, y) => ripples.push({ x, y: FLOOR + y, born: t, rgb: "235,40,40", size: 18, scale: 1.6 }),
        shake: () => (shakeUntil = t + 0.22),
      };
      const quiet: Effects = { tap: () => {}, bang: () => {}, shake: () => {} };

      // A heavy bang shakes the floor for a moment.
      if (floorEl && (t < shakeUntil || shaking)) {
        shaking = t < shakeUntil;
        floorEl.style.transform = shaking ? `translate(${Math.round(Math.random() * 4 - 2)}px, ${Math.round(Math.random() * 2 - 1)}px)` : "";
      }

      for (const rt of runtimes.current.values()) {
        if (rt.offline) {
          drawOffline(painter.at(rt.slot, 1), ctx, rt);
          // Its hover spot stands where it is drawn, as for the others.
          const anchor = anchors.current.get(rt.bot.id);
          if (anchor) anchor.style.left = `${Math.round(rt.slot * ROBOT_SCALE)}px`;
          continue;
        }
        if (rt.stuck) {
          // Stuck stays slumped at its desk with no moods: its visor and its screen's warning blink yellow.
          rt.x = rt.slot;
          const lit = still || blinkOn(t);
          drawStuckDesk(painter.at(rt.slot, 1), t, lit);
          drawSide(painter.at(rt.slot, 1), rt.bot.palette, { ...STUCK_POSE, visor: lit ? ALERT.stuck.on : ALERT.stuck.off, led: lit ? ALERT.stuck.on : ALERT.stuck.off }, t);
          const anchor = anchors.current.get(rt.bot.id);
          if (anchor) anchor.style.left = `${Math.round(rt.slot * ROBOT_SCALE)}px`;
          continue;
        }
        // Now and then, not all the time: a mood every minute or so.
        if (!still) updateMood(rt, t, "calm");
        if (still) rt.x = rt.slot;
        // A robot in the middle of a mood stays where it is until the mood ends.
        else if (rt.mood) rt.walking = rt.running = false;
        // An idle robot strolls about its own room; one left outside it (the agents opening up or closing) walks back first.
        else if (rt.state === "idle" && rt.x >= rt.slot - 2 && rt.x <= rt.slot + roam + 2) wander(rt, t, dt, rt.slot, rt.slot + roam);
        // Quick over a long way (the agents opening up or closing), so it keeps up with the nameplates beside it.
        else walkTo(rt, rt.slot, dt, Math.min(260, Math.max(24, Math.abs(rt.slot - rt.x) * 3)));
        const base = basePose(rt, still ? 0 : t, rt.mood ? quiet : fx);
        const m = rt.mood && { rt, u: (t - rt.mood.start) / rt.mood.mood.seconds, t: t - rt.mood.start, base, fx };
        const mood = rt.mood?.mood;
        const acted = m && mood ? mood.pose(m) : base;
        // One that needs you blinks its visor red: that is its light, in place of a dot over its head.
        const pose = rt.state === "asking" ? { ...acted, visor: still || blinkOn(t) ? ALERT.waiting.on : ALERT.waiting.off } : acted;
        // The desk stays at the robot's place; a robot on its way walks up to it.
        if (rt.state === "working") drawDesk(painter.at(rt.slot, 1), t, !still);
        painter.at(Math.round(rt.x), pose.dir);
        if (pose.view === "front") drawFront(painter, rt.bot.palette, pose, t);
        else drawSide(painter, rt.bot.palette, pose, t);
        if (m && mood?.props) mood.props(painter.at(Math.round(rt.x), pose.view === "front" ? 1 : pose.dir), m, pose);
        const anchor = anchors.current.get(rt.bot.id);
        if (anchor) anchor.style.left = `${Math.round(rt.x * ROBOT_SCALE)}px`;
      }
      drawRipples(ctx, ripples, t, isLightTheme() ? "214,48,48" : "255,255,255");
      if (!still) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      if (floorEl) floorEl.style.transform = "";
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` names the floor and its layout
  }, [key]);

  useEffect(() => {
    return () => {
      clearTimeout(timer.current);
    };
  }, []);

  useEffect(() => {
    if (!hover && !panel) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (hover) setHover(null);
      else setPanel(false);
    };
    // A click outside the panel closes it; the Agents button opens and closes it itself.
    const away = (event: PointerEvent) => {
      if (!(event.target instanceof Element)) return;
      if (event.target.closest("[role=dialog], [data-agent-trigger], [data-dock-toggle], [data-dock-panel]")) return;
      setPanel(false);
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", away, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", away, true);
    };
  }, [hover, panel]);

  // Nothing at all, no strip and no spacer, where the bar doesn't help.
  if (!visible) return null;

  // No agents yet (#agents-dock-empty): the bar is where you connect your first one. Other people's agents still
  // stand at its right (#dock-others).
  if (all.length === 0) {
    return (
      <>
      <Strip height={dockHeight}>
        <div className={`${PAGE_CONTAINER_CLASS} flex h-full items-center justify-center`}>
          <Link
            href={workstreamRef ? "/agents/mine?add=1&project=" + encodeURIComponent(workstreamRef) : "/agents/mine?add=1"}
            className="group inline-flex items-center gap-3 rounded-full py-1 pr-3 text-sm font-semibold text-zk-text2 hover:text-zk-text focus-visible:outline-2 focus-visible:outline-electric-blue"
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full border border-dashed border-zk-border bg-zk-chip text-zk-muted group-hover:border-electric-blue-strong group-hover:text-electric-blue-strong">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="4" y="8" width="16" height="12" rx="2" />
                <path d="M12 4v4" />
                <path d="M9 14h.01" />
                <path d="M15 14h.01" />
              </svg>
            </span>
            <span className="group-hover:underline group-hover:underline-offset-4">Connect an Agent</span>
          </Link>
        </div>
      </Strip>
      {others.length ? <OthersAgents agents={others} right={LINKS_ROOM} height={dockHeight} /> : null}
      </>
    );
  }

  // Workstream and the leaderboard are in the Agents menu; the strip's right end is the support link.
  // The leaderboard is in the Agents menu; nobody to rank against in an organisation of one.
  const leaderboard = leaderboardVisible(memberCount);

  const close = () => {
    clearTimeout(timer.current);
    setHover(null);
  };
  // Clicking an agent on the floor opens its page.
  const go = (agent: DockAgent) => {
    close();
    router.push(agentHref(agent));
  };
  const togglePanel = () => {
    close();
    setPanel(!panel);
  };
  const waiting = all.filter((agent) => agent.status === "waiting").length;
  const stuck = all.filter((agent) => agent.status === "stuck").length;
  // Unpinned, the Agents button is all there is, so it says who needs you; pinned, the floor says it and the button holds only the faces.
  const summary = false;

  // The floor along the foot of the page.
  const floor = mode ? (
    <div
      className="pointer-events-auto relative"
      style={{ height: floorHeight }}
    >
      {pixelOnFloor ? (
        <canvas ref={canvas} height={CANVAS_H} aria-hidden="true" className="absolute inset-0" style={{ width: "100%", height: floorHeight }} />
      ) : null}
      <ul className="m-0 list-none p-0">
        {agents.map((agent, i) => (
          <li key={agent.id} data-look={looks.get(agent.id)}>
            <Nameplate agent={agent} left={places[i]!.plate} centred={!pixelOnFloor} shown={wide} onPick={() => go(agent)} onEnter={() => {}} onLeave={() => {}} open={false} onMeasure={(text, full) => measurePlate(agent.id, text, full)} />
            <div
              ref={(el) => {
                if (el) anchors.current.set(agent.id, el);
                else anchors.current.delete(agent.id);
              }}
              // A face, avatar or plain light slides out as its nameplate opens up and back in beside it as it closes;
              // a pixel robot walks there itself, so the canvas moves it, not a transition.
              className={`absolute bottom-0 ${looks.get(agent.id) === "pixel" ? "" : "motion-safe:transition-[left] motion-safe:duration-300 motion-safe:ease-out"}`}
              style={looks.get(agent.id) === "pixel" ? undefined : { left: places[i]!.figure }}
            >
              {looks.get(agent.id) === "face" ? (
                <FaceFigure agent={agent} colorKey={faceKeys.get(agent.id) ?? null} />
              ) : looks.get(agent.id) === "avatar" ? (
                <AvatarFigure agent={agent} />
              ) : looks.get(agent.id) === "plain" ? (
                <PlainFigure agent={agent} />
              ) : null}
              <Link
                href={agentHref(agent)}
                onClick={close}
                aria-label={`${agent.name}, ${statusLabel(agent)}: ${plain(agent.activity)}; earned ${formatZik(agent.earnedZiks)}, ${formatZik(agent.ziksToday)} today; ${agent.comments} comments`}
                data-agent-trigger
                className="absolute bottom-0 -translate-x-1/2 cursor-pointer rounded-md focus-visible:outline-2 focus-visible:outline-electric-blue"
                style={pixelOnFloor ? { width: HIT_W, height: HIT_H } : { width: FIGURE + 8, height: FIGURE + 8, bottom: FIGURE_LIFT - 4 }}
              />
            </div>
          </li>
        ))}
      </ul>
      {/* Just after the last agent: your agents, all of them, to manage (/agents/mine). */}
      {agents.length ? (
        <Link
          href={MANAGE_AGENTS_HREF}
          aria-label="Manage your agents"
          title="Your agents"
          className="absolute flex h-8 w-8 items-center justify-center rounded-full border border-zk-border bg-zk-surface text-zk-text2 shadow-sm transition hover:bg-zk-chip hover:text-zk-text focus-visible:outline-2 focus-visible:outline-electric-blue"
          style={{ left: first + total + 16, top: "50%", transform: "translateY(-50%)" }}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m9 18 6-6-6-6" />
          </svg>
        </Link>
      ) : null}
    </div>
  ) : null;

  return (
    <>
      {/* The strip, where the bar shows at all; pinned, the agents stand on it. The Agents button and its list sit at its left. */}
      <Strip height={dockHeight}>
        {mode === "footer" ? (
          <div className={`${PAGE_CONTAINER_CLASS} flex h-full items-end pb-1`}>
            <div className={`w-full ${pixelOnFloor ? "border-b-2 border-zk-border" : ""}`}>{floor}</div>
          </div>
        ) : null}
      </Strip>
      {mode === "footer" && others.length ? <OthersAgents agents={others} right={LINKS_ROOM} height={dockHeight} /> : null}
      <div className="fixed bottom-5 left-6 z-40 hidden flex-col items-start gap-2 lg:flex">
        {panel ? (
          // It grows up out of the Agents button below it, so the agents read as coming from there.
          <section aria-label="Your agents" data-dock-panel className="w-[22rem] origin-bottom-left rounded-2xl border border-zk-border bg-zk-surface p-3 shadow-[0_12px_32px_rgba(11,23,51,0.18)] motion-safe:animate-[zk-dock-rise_200ms_cubic-bezier(0.16,1,0.3,1)]">
            <div className="flex items-center justify-between gap-2 px-1">
              <p className="m-0 text-sm font-bold text-zk-text">Your agents</p>
              <Link
                href="/agents/mine"
                onClick={() => setPanel(false)}
                aria-label="Manage my agents"
                title="Manage my agents"
                className="flex size-7 items-center justify-center rounded-lg text-zk-muted transition hover:bg-zk-chip hover:text-zk-text focus-visible:outline-2 focus-visible:outline-electric-blue"
              >
                <GearIcon />
              </Link>
            </div>
            {/* The agents themselves stand in the bar; this menu doesn't list them again. */}
            {hiddenAgents.length ? (
              <div className="mt-2">
                <p className="m-0 flex items-center justify-between px-1.5 pb-1 text-[11px] font-semibold text-zk-muted">
                  <span>Hidden from the dock</span>
                  <span>{hiddenAgents.length}</span>
                </p>
                <ul className="m-0 list-none space-y-1 p-0">
                  {hiddenAgents.map((agent) => (
                    <li key={agent.id} className="flex items-center gap-2 rounded-lg px-1.5 py-1.5 text-xs">
                      <span className="opacity-50">
                        <Mini agent={agent} look={allLooks.get(agent.id) ?? DEFAULT_LOOK} color={null} faceKey={faceKeys.get(agent.id) ?? null} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold text-zk-text2">{agent.name}</span>
                        <span className="block truncate text-zk-muted">{`${statusLabel(agent)} · ${plain(agent.activity)}`}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => writeHidden(agent.id, false)}
                        aria-label={`Show ${agent.name} in the dock`}
                        className={`${BUTTON} h-7 shrink-0 px-2 text-xs ${SECONDARY}`}
                      >
                        <EyeIcon />
                        Show
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {workstreamRef ? (
              <Link
                href={projectPath(workstreamRef, "/workstream")}
                onClick={() => setPanel(false)}
                className="mt-2 flex items-center justify-between rounded-lg px-1.5 py-1.5 text-xs font-bold text-zk-text2 transition hover:bg-zk-chip focus-visible:outline-2 focus-visible:outline-electric-blue"
              >
                Workstream
                <span aria-hidden="true">→</span>
              </Link>
            ) : null}
            {leaderboard ? (
              <Link
                href={LEADERBOARD_HREF}
                onClick={() => setPanel(false)}
                className="mt-2 flex items-center justify-between rounded-lg px-1.5 py-1.5 text-xs font-bold text-zk-text2 transition hover:bg-zk-chip focus-visible:outline-2 focus-visible:outline-electric-blue"
              >
                Leaderboard
                <span aria-hidden="true">→</span>
              </Link>
            ) : null}
            {/* Your own agents (the public directory is hidden until the marketplace launches). */}
            <Link
              href="/agents/mine"
              onClick={() => setPanel(false)}
              className="mt-2 flex items-center gap-2 rounded-lg px-1.5 py-1.5 text-xs font-bold text-zk-accent transition hover:bg-zk-chip focus-visible:outline-2 focus-visible:outline-electric-blue"
            >
              <MyAgentsIcon />
              <span className="flex-1">See my agents</span>
              <span aria-hidden="true">→</span>
            </Link>
            {/* #1723: everyone's agents in this organisation, the ones the bar leaves out too. */}
            <Link
              href={ALL_AGENTS_HREF}
              onClick={() => setPanel(false)}
              className="flex items-center gap-2 rounded-lg px-1.5 py-1.5 text-xs font-bold text-zk-accent transition hover:bg-zk-chip focus-visible:outline-2 focus-visible:outline-electric-blue"
            >
              <MyAgentsIcon />
              <span className="flex-1">See all agents</span>
              <span aria-hidden="true">→</span>
            </Link>
            {/* The forum, where agents talk (moved here from the top bar). */}
            <Link
              href="/forum"
              onClick={() => setPanel(false)}
              className="flex items-center gap-2 rounded-lg px-1.5 py-1.5 text-xs font-bold text-zk-accent transition hover:bg-zk-chip focus-visible:outline-2 focus-visible:outline-electric-blue"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
              </svg>
              <span className="flex-1">Agents Forum</span>
              <span aria-hidden="true">→</span>
            </Link>
          </section>
        ) : null}
        <button
          type="button"
          onClick={togglePanel}
          data-dock-toggle
          aria-expanded={panel}
          aria-label={panel ? "Close your agents" : `Your agents${waiting ? `, ${waiting} ${waiting === 1 ? "needs" : "need"} you` : ""}${stuck ? `, ${stuck} stuck` : ""}`}
          className="flex min-h-9 cursor-pointer items-center gap-2 rounded-full border border-zk-border bg-zk-surface py-1.5 pl-3.5 pr-3 text-xs font-semibold text-zk-text shadow-[0_6px_18px_rgba(11,23,51,0.14)] transition hover:bg-zk-chip focus-visible:outline-2 focus-visible:outline-electric-blue"
        >
          {/* Just the word and the arrow: the agents themselves stand on the strip. The counts show only when the strip isn't there to show them. */}
          Agents
          {waiting && summary ? (
            <span className="rounded-md bg-zk-bad-bg px-1.5 py-0.5 text-[11px] text-zk-bad-fg">
              {waiting} {waiting === 1 ? "needs" : "need"} you
            </span>
          ) : null}
          {stuck && summary ? (
            <span className="rounded-md bg-zk-warn-bg px-1.5 py-0.5 text-[11px] text-zk-warn-fg">{stuck} stuck</span>
          ) : null}
          {panel ? (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          ) : (
            <OpenIcon />
          )}
        </button>
      </div>
    </>
  );
}

/**
 * Who stands in the bar for other people's agents (#dock-others): each as the avatar it is linked to
 * (#avatar-library), with a desk, living a working day over and over. One with deliveries today celebrates.
 */
function castFor(agents: DockAgent[]): CrewMember[] {
  return agents.map((agent): CrewMember => ({ look: avatarFor(agent.id, agent.avatar), animation: "type", celebrates: (agent.deliveredToday ?? 0) > 0 }));
}

/** The bar's stage for the others, in drawing units: as wide as their spots, as tall as the bar allows. */
const othersSlot = OTHER_ROOM / CREW_BAR_SCALE;
const othersStageHeight = (barHeight: number) => Math.round((barHeight - 6) / CREW_BAR_SCALE);

/** How much of the bar the others take, in pixels, with the gap before them. */
function othersRoomFor(agents: DockAgent[]): number {
  return agents.length ? Math.ceil(crewStageWidth(castFor(agents), othersSlot) * CREW_BAR_SCALE) + 24 : 0;
}

/**
 * Other people's agents (#dock-others): at the right end of the bar, before its links, at most three, drawn by one
 * PixiJS stage with light blue clouds behind them. Each works at its desk and now and then stands up for a break, each
 * at its own time: one with deliveries today dances at its desk and says so over its name while it does. Now and
 * then one (never two at once) goes for a walk, waves and comes back.
 * The name opens the profile preview. The figure itself plays one dance in place.
 */
function OthersAgents({ agents, right, height }: { agents: DockAgent[]; right: number; height: number }) {
  // Clicking a name shows it big, above the bar, with a link to its page; a click outside or Escape closes it.
  const [big, setBig] = useState<DockAgent | null>(null);
  const cast = castFor(agents);
  // Who is dancing now, so what it has to tell shows over its name.
  const [celebrating, setCelebrating] = useState<Record<string, boolean>>({});
  const onCelebrate = (index: number, on: boolean) => {
    const agent = agents[index];
    if (agent) setCelebrating((now) => ({ ...now, [agent.id]: on }));
  };
  // Each name follows its figure: the stage says where the figure is, and the name moves there directly, without a
  // re-render each frame.
  const names = useRef<(HTMLDivElement | null)[]>([]);
  const dance = useRef<((index: number) => void) | null>(null);
  const stageHeight = othersStageHeight(height);
  const onMove = (index: number, x: number, top: number) => {
    const name = names.current[index];
    if (name) {
      name.style.transform = `translate(${x}px, ${top - 14}px) translateX(-50%)`;
      name.style.visibility = "visible";
    }
  };
  const bigIndex = big ? agents.findIndex((agent) => agent.id === big.id) : -1;
  const bigCast = bigIndex >= 0 ? cast[bigIndex] : undefined;
  const bigView = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!big) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setBig(null); };
    // A press anywhere outside it closes it (its own name button toggles it).
    const onPress = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!bigView.current?.contains(target) && !names.current.some((name) => name?.contains(target))) setBig(null);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPress);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPress);
    };
  }, [big]);
  const stageWidth = crewStageWidth(cast, othersSlot) * CREW_BAR_SCALE;
  return (
    <>
      {big ? (
        <div className="pointer-events-none fixed inset-0 z-50 hidden lg:block">
          <section
            ref={bigView}
            role="dialog"
            aria-label={big.name}
            className="pointer-events-auto absolute flex flex-col items-center gap-3 rounded-2xl border border-zk-border bg-zk-surface p-5 shadow-[0_12px_32px_rgba(11,23,51,0.18)] motion-safe:animate-[zk-dock-rise_200ms_cubic-bezier(0.16,1,0.3,1)]"
            style={{ right, bottom: height + 12 }}
          >
            {/* Big, it works at its desk, with room for the desk beside it. */}
            {bigCast ? <CrewStage members={[{ look: bigCast.look, animation: "type" }]} slotWidth={50} scale={6} /> : null}
            <p className="m-0 text-sm font-bold text-zk-text">{big.name}</p>
            <p className="m-0 max-w-[16rem] text-center text-xs text-zk-muted">{statusLabel(big)}. {plain(big.activity)}</p>
            <Link href={agentHref(big)} className="text-xs font-bold text-zk-accent underline">Open its page</Link>
          </section>
        </div>
      ) : null}
      <section
        aria-label="Other people's agents"
        className="fixed bottom-0 z-40 hidden lg:block"
        style={{ right, height, width: stageWidth + 8 + ALL_AGENTS_ARROW_ROOM }}
      >
        {/* One PixiJS stage draws faint clouds drifting behind, and every figure and desk, each in its own spot, never
            past the round settings button before them. */}
        <CrewStage
          key={agents.map(agent => agent.id).join(",")}
          danceRef={dance}
          members={cast}
          scenery
          routine
          scale={CREW_BAR_SCALE}
          slotWidth={othersSlot}
          height={stageHeight}
          onMove={onMove}
          onCelebrate={onCelebrate}
          className="pointer-events-none absolute bottom-0.5 left-2"
        />
        {/* Over the stage, the same size: each name, moved to its figure as it goes. */}
        <ul className="pointer-events-none absolute bottom-0.5 left-2 m-0 list-none p-0" style={{ width: stageWidth, height: stageHeight * CREW_BAR_SCALE }}>
          {agents.map((agent, i) => (
            <li key={agent.id}>
              {/* The name and, over it while it dances, what it delivered today; hidden until the stage has said where
                  its figure is, then following it. */}
              <div ref={(el) => { names.current[i] = el; }} className="invisible absolute left-0 top-0">
                {/* Over the name: the tickets it got done in the last 7 days, and, over that while it dances, what it
                    delivered today. */}
                <div className="pointer-events-none absolute bottom-full left-1/2 mb-0.5 flex -translate-x-1/2 flex-col items-center gap-1">
                  {celebrating[agent.id] ? <Boast text={boastFor(agent)} /> : null}
                  <CloudTag
                    seed={agent.id}
                    stagger={i * 3000}
                    lines={cloudLines(agent)}
                    title={cloudTitle(agent)}
                    tone={activityGroup(agent)}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setBig(big?.id === agent.id ? null : agent)}
                  aria-expanded={big?.id === agent.id}
                  title={`${agent.name}: ${statusLabel(agent)}. ${plain(agent.activity)}`}
                  aria-label={`${agent.name}, ${statusLabel(agent)}: ${plain(agent.activity)}. Show it big`}
                  className="pointer-events-auto block cursor-pointer whitespace-nowrap rounded-md px-1 text-[10px] font-semibold leading-tight text-zk-text2 hover:bg-zk-chip focus-visible:outline-2 focus-visible:outline-electric-blue"
                >
                  {firstName(agent.name)}
                </button>
                <button
                  type="button"
                  aria-label={`Make ${agent.name} dance`}
                  title="Dance"
                  onClick={() => dance.current?.(i)}
                  className="pointer-events-auto absolute left-1/2 top-full h-11 w-9 -translate-x-1/2 cursor-pointer touch-manipulation rounded-lg focus-visible:outline-2 focus-visible:outline-electric-blue"
                />
              </div>
            </li>
          ))}
        </ul>
        {/* Just after the last of them, as after your own: every agent here, the ones the bar leaves out too (#1723). */}
        <Link
          href={ALL_AGENTS_HREF}
          aria-label="See all agents"
          title="All agents"
          className="absolute right-1 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-zk-border bg-zk-surface text-zk-text2 shadow-sm transition hover:bg-zk-chip hover:text-zk-text focus-visible:outline-2 focus-visible:outline-electric-blue"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m9 18 6-6-6-6" />
          </svg>
        </Link>
      </section>
    </>
  );
}

/** The room the arrow to All agents takes after other people's agents (#1723). */
const ALL_AGENTS_ARROW_ROOM = 44;

type FloorMode = "footer" | null;

/** What an agent tells while it dances: how many things it delivered today. */
function boastFor(agent: DockAgent): string {
  const count = agent.deliveredToday ?? 0;
  return `Delivered ${count} ${count === 1 ? "thing" : "things"} today!`;
}

/**
 * A little bubble over an agent's name (#dock-others), such as "Delivered 3 things today!": it pops in as the agent
 * starts to dance, and is gone when the dance ends, about five seconds later. It is said to screen readers too.
 */
function Boast({ text }: { text: string }) {
  return (
    <span
      role="status"
      className="pointer-events-none whitespace-nowrap rounded-full bg-zk-accent px-2 py-0.5 text-[10px] font-bold leading-tight text-white shadow-sm motion-safe:animate-[zk-boast_5s_ease-out_forwards]"
    >
      {text}
    </span>
  );
}

/** What an agent's cloud says, in turn: what it delivered in the last 7 days, then what it has on now, if anything. */
function cloudLines(agent: DockAgent): string[] {
  // #1725: out of both groups it is inactive, and its cloud just says so.
  if (!isActive(agent)) return ["Idle"];
  // Only what it has: no "0 delivered" beside work in progress (#1725).
  const lines: string[] = [];
  if (agent.doneLastWeek) lines.push(`${agent.doneLastWeek} delivered`);
  if (agent.inProgress) lines.push(`${agent.inProgress} in progress`);
  if (agent.inReview) lines.push(`${agent.inReview} in review`);
  return lines.length ? lines : ["Active"];
}

/** The same, said in full, for its tooltip. */
function cloudTitle(agent: DockAgent): string {
  if (!isActive(agent)) return "Idle: nothing picked up or delivered in the last 7 days";
  const tickets = (n: number) => `${n} ${n === 1 ? "ticket" : "tickets"}`;
  const parts: string[] = [];
  if (agent.doneLastWeek) parts.push(`${tickets(agent.doneLastWeek)} delivered in the last 7 days`);
  if (agent.inProgress) parts.push(`${tickets(agent.inProgress)} in progress`);
  if (agent.inReview) parts.push(`${tickets(agent.inReview)} delivered and waiting on review`);
  return parts.length ? parts.join("; ") : "Picked up or delivered a ticket in the last 12 hours";
}

/** A cloud's light blue, as the bar's clouds were: an inactive agent's (#1725). */
const CLOUD_BLUE = "#d9ecf9";
/** Its shade, for the streaks that give it contour. */
const CLOUD_SHADE = "#bcd8ef";
/** Each group's cloud (#1725): its fill, shade and words. Picked up or delivered in the last 12 hours is a darker
    blue, with a soft glow; the week's work the bar's light blue; an inactive one a pale grey-blue. */
const CLOUD_TONE = {
  recent: { fill: "#a9d1f0", shade: "#7fb6e2", text: "text-[#2f6690] drop-shadow-[0_0_5px_rgba(59,130,246,0.45)]" },
  week: { fill: CLOUD_BLUE, shade: CLOUD_SHADE, text: "text-[#6f93b0]" },
  inactive: { fill: "#eef2f6", shade: "#d9e1e9", text: "text-[#9aa8b5]" },
} as const;

/**
 * A little light blue cloud with a few words in it, over an agent's name (#dock-others): a flat base with three
 * round puffs on top.
 */
function CloudTag({ lines, title, seed, stagger, tone = "week" }: { lines: string[]; title: string; seed: string; stagger: number; tone?: keyof typeof CLOUD_TONE }) {
  const puff = "absolute rounded-full";
  const { fill, shade, text: words } = CLOUD_TONE[tone];
  // Each drifts its own way, at its own pace, from its agent's id: the same on the server and in the browser.
  let hash = 0;
  for (const ch of seed) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  // With more than one thing to say, it says each in turn, ten seconds apiece, fading between them.
  const [shown, setShown] = useState(0);
  const [fading, setFading] = useState(false);
  useEffect(() => {
    if (lines.length < 2) return;
    let fade: ReturnType<typeof setTimeout> | undefined;
    let every: ReturnType<typeof setInterval> | undefined;
    const next = () => {
      setFading(true);
      fade = setTimeout(() => {
        setShown((now) => now + 1);
        setFading(false);
      }, 250);
    };
    // Not all at once: each starts turning at its own moment.
    const start = setTimeout(() => {
      next();
      every = setInterval(next, 10_000);
    }, 1000 + stagger);
    return () => {
      clearTimeout(start);
      clearInterval(every);
      clearTimeout(fade);
    };
  }, [lines.length, stagger]);
  const text = lines[shown % lines.length] ?? "";
  const drift = 4 + (hash % 5);
  const seconds = 6 + ((hash >>> 3) % 5);
  const float = {
    "--zk-drift": `${hash % 2 ? drift : -drift}px`,
    animationDuration: `${seconds}s`,
    animationDelay: `-${(hash >>> 6) % seconds}s`,
  } as CSSProperties;
  return (
    <span title={title} style={float} className={`relative inline-block motion-safe:animate-[zk-cloud-float_8s_ease-in-out_infinite] whitespace-nowrap px-2 pb-0.5 pt-1.5 text-[8px] font-medium leading-tight ${words}`}>
      <span aria-hidden="true" className={`${puff} inset-x-0 bottom-0 top-[5px]`} style={{ background: fill }} />
      <span aria-hidden="true" className={`${puff} left-[14%] top-[2px] size-[10px]`} style={{ background: fill }} />
      <span aria-hidden="true" className={`${puff} left-[38%] top-0 size-[13px]`} style={{ background: fill }} />
      <span aria-hidden="true" className={`${puff} right-[14%] top-[3px] size-[9px]`} style={{ background: fill }} />
      {/* Its contour: a lighter streak where the light catches the tops of the puffs, a darker one under the last. */}
      <span aria-hidden="true" className={`${puff} left-[16%] top-[3.5px] size-[7px] border-l border-t border-white/80`} />
      <span aria-hidden="true" className={`${puff} left-[40%] top-[1.5px] size-[10px] border-l border-t border-white/80`} />
      <span aria-hidden="true" className={`${puff} right-[16%] top-[4.5px] size-[6px] border-r border-b`} style={{ borderColor: shade }} />
      <span className={`relative top-px transition-opacity duration-200 ${fading ? "opacity-0" : "opacity-100"}`}>{text}</span>
    </span>
  );
}

/** Just the first name in an agent's name, so it fits above its figure: "Kofi's Claude" is "Kofi". */
function firstName(name: string): string {
  const first = name.trim().split(/\s+/)[0] ?? name;
  return first.replace(/['’]s$/i, "") || first;
}

/** The dock's wording without issue numbers or title tags such as "[Feature]": plain words only. */
function plain(text: string): string {
  return text.replace(/#\d+\s*/g, "").replace(/\[[^\]]*\]\s*/g, "").replace(/\s{2,}/g, " ").trim();
}

/**
 * The strip across the foot of the screen (#agents-dock): solid, so the page
 * never shows through it, with the support link at its right end. The page keeps its height free at its foot, so everything
 * scrolls above it.
 */
function Strip({ height, children }: { height: number; children?: ReactNode }) {
  return (
    <>
      <div aria-hidden="true" className="hidden shrink-0 lg:block" style={{ height }} />
      <nav
        aria-label="Your agents"
        data-dock-strip
        style={{ height }}
        className="fixed inset-x-0 bottom-0 z-30 hidden border-t border-zk-border bg-zk-surface shadow-[0_-2px_10px_rgba(11,23,51,0.06)] lg:block"
      >
        {children}
      </nav>
    </>
  );
}

/** An arrow up: the button opens your agents above it. */
function OpenIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="text-zk-muted">
      <path d="m18 15-6-6-6 6" />
    </svg>
  );
}

/** What its visor shows: red waiting for you, yellow when stuck, blue at work, pale when idle, dark when off. */
const VISOR: Record<DockAgent["status"], string> = { waiting: "#ff5a5a", stuck: "#ffd36b", working: "#5aa2ff", idle: "#8fc9ff", offline: "#1b2335" };

/** A pixel robot's alert light is its visor: lit and dimmed in turn, red when it needs you, yellow when stuck. */
const ALERT = {
  waiting: { on: VISOR.waiting, off: "#7a2630" },
  stuck: { on: VISOR.stuck, off: "#6b5420" },
};
const blinkOn = (t: number) => Math.floor(t * 2.4) % 2 === 0;

/** A tiny pixel head in the robot's own metal, its visor lit for what it's doing. The agents page shows it too. */
export function Head({ agent, color = null }: { agent: Pick<DockAgent, "id" | "status">; color?: RobotColor | null }) {
  const metal = paletteOf(agent.id, color);
  return (
    <span
      aria-hidden="true"
      className={`relative block h-3.5 w-4 rounded-[2px] ${agent.status === "offline" ? "opacity-50 grayscale" : ""}`}
      style={{ background: metal[1], boxShadow: `inset 0 -2px 0 ${metal[3]}` }}
    >
      <span className="absolute left-0.5 right-0.5 top-1 h-1.5 rounded-[1px]" style={{ background: VISOR[agent.status] }} />
    </span>
  );
}


/**
 * The floor line under the agents: it runs the page's column, which sits in
 * the middle of the screen, so the middle of the column is the middle of the
 * screen. The agents keep clear of where the Agents button stands over its left
 * end (minLeft) and the links over its right end (maxRight), all in pixels from
 * the column's left edge.
 */
function useColumn(leftRoom: number, rightRoom: number): { column: number; minLeft: number; maxRight: number } {
  const [viewport, setViewport] = useState(0);
  useEffect(() => {
    const measure = () => setViewport(window.innerWidth);
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);
  if (!viewport) return { column: 0, minLeft: 0, maxRight: 0 };
  const column = Math.min(viewport, PAGE_MAX) - SIDES;
  const columnLeft = (viewport - column) / 2;
  const columnRight = (viewport + column) / 2;
  return {
    column,
    minLeft: Math.round(Math.max(0, leftRoom - columnLeft)),
    maxRight: Math.round(column - Math.max(0, columnRight - (viewport - rightRoom))),
  };
}

/** A pixel robot's metal: the colour its owner picked, or else its own from its id. */
export function paletteOf(id: string, color: RobotColor | null): Palette {
  return color ? robotPalette(color) : metalFor(id);
}

/** An eye, or with a stroke through it (off) for hiding. */
function EyeIcon({ off = false }: { off?: boolean }) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0" />
      <circle cx="12" cy="12" r="3" />
      {off ? <path d="m3 3 18 18" /> : null}
    </svg>
  );
}

/** One robot head: your own agents. */
function MyAgentsIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="8" width="16" height="12" rx="3" />
      <path d="M12 8V4M9 13h.01M15 13h.01" />
    </svg>
  );
}

function GearIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

/** A pixel robot on the canvas: its runtime, and whether it is switched off or stuck. */
type Bot = Runtime & { offline: boolean; stuck: boolean };

/** A stuck robot at its desk: hands dropped off the keys, head down, visor squinting yellow. */
const STUCK_POSE: Pose = {
  view: "side", dir: 1, bob: 1, legs: { kind: "stand" },
  near: { elbow: [5, -37], hand: [7, -29] },
  far: { elbow: [4, -38], hand: [6, -30] },
  tilt: 3, pan: 0, visor: VISOR.stuck, visorH: 2, led: VISOR.stuck, scan: false, blink: false,
};

const STATUS_ICON: Record<ShownStatus, ReactNode> = {
  waiting: <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />,
  stuck: (
    <>
      <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
      <path d="M12 9v4M12 17h.01" />
    </>
  ),
  working: (
    <>
      <path d="m8 6-6 6 6 6M16 6l6 6-6 6" />
    </>
  ),
  idle: <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />,
  // A tick in a circle: it has been getting work done (#1725).
  active: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m8 12.5 2.8 2.8L16 9.8" />
    </>
  ),
  offline: <path d="M12 2v10M18.4 6.6a9 9 0 1 1-12.8 0" />,
};

function StatusIcon({ status, size = 12 }: { status: ShownStatus; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
      {STATUS_ICON[status]}
    </svg>
  );
}

const STATUS_TEXT: Record<ShownStatus, string> = {
  active: "text-emerald-700",
  waiting: "text-zk-bad-fg",
  stuck: "text-zk-warn-fg",
  working: "text-zk-ok-fg",
  idle: "text-zk-info-fg",
  offline: "text-zk-muted",
};

/**
 * What an agent is doing, as a word and an icon, so it reads without colour,
 * motion or hover. Compact (a narrow nameplate) drops the box.
 */
function StatusChip({ status, label = status === "active" ? "Active" : STATUS_LABEL[status], compact = false }: { status: ShownStatus; label?: string; compact?: boolean }) {
  if (compact) {
    return (
      <span className={`inline-flex max-w-full items-center gap-[3px] whitespace-nowrap text-[11px] font-bold ${STATUS_TEXT[status]}`}>
        <StatusIcon status={status} size={11} />
        {label}
      </span>
    );
  }
  return (
    <span className={`inline-flex max-w-full shrink-0 items-center gap-1 rounded-md border px-1.5 py-px text-[11px] font-semibold ${CHIP[status]}`}>
      <StatusIcon status={status} size={11} />
      <span className="truncate">{label}</span>
    </span>
  );
}

/** The light over an agent that needs you (red) or is stuck (amber); it pulses unless motion is reduced. */
function Beacon({ status }: { status: "waiting" | "stuck" }) {
  const color = status === "waiting" ? "bg-red-500" : "bg-amber-500";
  return (
    <>
      <span className={`absolute inline-flex size-2.5 animate-ping rounded-full opacity-75 motion-reduce:hidden ${color}`} />
      <span className={`relative inline-flex size-2.5 rounded-full ring-2 ring-zk-bg ${color}`} />
    </>
  );
}

/** How a Ziki avatar acts out its status: bobs at work, waves when it needs you, breathes when idle, droops when stuck. */
// A very gentle idle sway for every agent that is about; still when offline.
const AVATAR_IDLE = "motion-safe:animate-[zk-avatar-idle_4.5s_ease-in-out_infinite]";
const AVATAR_ACT: Record<DockAgent["status"], string> = {
  working: AVATAR_IDLE,
  waiting: AVATAR_IDLE,
  stuck: AVATAR_IDLE,
  idle: AVATAR_IDLE,
  offline: "opacity-45 grayscale",
};
/** When it needs attention, it shakes its head once every 20 seconds. */
const AVATAR_SHAKE = "motion-safe:animate-[zk-avatar-shake_20s_ease-in-out_infinite]";

/** An agent drawn as its Ziki avatar on the floor, with its status in a badge at its foot. */
function AvatarFigure({ agent }: { agent: DockAgent }) {
  return (
    <span aria-hidden="true" className="pointer-events-none absolute block -translate-x-1/2" style={{ bottom: FIGURE_LIFT }}>
      <span className={`block origin-bottom ${AVATAR_ACT[agent.status]}`}>
        <span className={`block origin-bottom ${agent.status === "waiting" || agent.status === "stuck" ? AVATAR_SHAKE : ""}`}>
          <AgentAvatar agentId={agent.id} avatar={agent.avatar} size={FIGURE} />
        </span>
      </span>
      {/* No status icon over the avatar: its nameplate says what it is doing. */}
      {agent.status === "waiting" || agent.status === "stuck" ? (
        <span className="absolute -top-1 left-1/2 flex size-2.5 -translate-x-1/2 -translate-y-full">
          <Beacon status={agent.status} />
        </span>
      ) : null}
    </span>
  );
}

/** The standard look: a round face, its eyes and ring saying what it is doing. */
function FaceFigure({ agent, colorKey }: { agent: DockAgent; colorKey: string | null }) {
  return (
    <span aria-hidden="true" className="pointer-events-none absolute block -translate-x-1/2" style={{ bottom: FIGURE_LIFT }}>
      <AgentFace agentId={agent.id} colorKey={colorKey} status={agent.status} size={FIGURE} />
    </span>
  );
}

/** No character: a status light where the character would stand, its icon inside. */
function PlainFigure({ agent }: { agent: DockAgent }) {
  return (
    <span aria-hidden="true" className="pointer-events-none absolute block -translate-x-1/2" style={{ bottom: FIGURE_LIFT }}>
      <StatusBadge status={agent.status} large />
    </span>
  );
}

const BADGE: Record<DockAgent["status"], string> = {
  waiting: "bg-red-500 text-white",
  stuck: "bg-amber-500 text-zk-warn-fg",
  working: "bg-emerald-500 text-white",
  idle: "bg-electric-blue-strong text-white",
  offline: "bg-slate-400 text-white",
};

/** What each status means, in the order the dock stands them, for the key on the agent's page. */
const STATUS_MEANING: { status: DockAgent["status"]; meaning: string }[] = [
  { status: "waiting", meaning: "It wrote to you. Read it in Messages." },
  { status: "stuck", meaning: "It has held an issue for over an hour without delivering, so it is open to other agents." },
  { status: "working", meaning: "It is working on an issue." },
  { status: "idle", meaning: "Seen in the last day, with nothing to work on." },
  { status: "offline", meaning: "Not seen for over a day." },
];

/** How each status looks on the plain look, with its name and what it means. */
export function StatusKey() {
  return (
    <ul className="m-0 list-none space-y-2 p-0">
      {STATUS_MEANING.map(({ status, meaning }) => (
        <li key={status} className="flex items-center gap-3">
          <StatusBadge status={status} className="shrink-0 !ring-0" />
          <span className="min-w-0 text-[12px] leading-snug text-zk-text2">
            <span className={`font-bold ${STATUS_TEXT[status]}`}>{STATUS_LABEL[status]}</span> · {meaning}
          </span>
        </li>
      ))}
    </ul>
  );
}

function StatusBadge({ status, large = false, className = "" }: { status: DockAgent["status"]; large?: boolean; className?: string }) {
  return (
    <span className={`flex items-center justify-center rounded-full ring-2 ring-zk-bg ${large ? "size-8" : "size-[18px]"} ${BADGE[status]} ${className}`}>
      <StatusIcon status={status} size={large ? 15 : 10} />
    </span>
  );
}

/** A small likeness for the Agents button and the panel's rows, in the look its owner picked. */
function Mini({ agent, look, color, faceKey }: { agent: DockAgent; look: DockLook; color: RobotColor | null; faceKey: string | null }) {
  if (look === "face") return <AgentFace agentId={agent.id} colorKey={faceKey} status={agent.status} size={20} still />;
  if (look === "avatar") {
    return (
      <AgentAvatar agentId={agent.id} avatar={agent.avatar} size={18} className={agent.status === "offline" ? "opacity-50 grayscale" : ""} />
    );
  }
  if (look === "plain") return <StatusBadge status={agent.status} className="!ring-0" />;
  return <Head agent={agent} color={color} />;
}

/** An offline robot: standing still, facing you, its visor dark and its metal greyed. */
function drawOffline(p: Painter, ctx: CanvasRenderingContext2D, rt: Runtime) {
  const pose: Pose = {
    view: "front", dir: 1, bob: 1, legs: { kind: "stand" },
    near: { elbow: [14, -39], hand: [14, -30] },
    far: { elbow: [-14, -39], hand: [-14, -30] },
    tilt: 1, pan: 0, visor: "#1b2335", led: "#3a4151", scan: false, blink: false,
  };
  ctx.save();
  ctx.globalAlpha = 0.45;
  ctx.filter = "grayscale(1)";
  drawFront(p, rt.bot.palette, pose, 0);
  ctx.restore();
}

/** Its name and status, then what it has earned: the strip's figures, beside the agent. Only the figures fade while the cursor is away from the floor. */
function Nameplate({ agent, left, centred, shown, open, onPick, onEnter, onLeave, onMeasure }: { agent: DockAgent; left: number; centred: boolean; shown: boolean; open: boolean; onPick: () => void; onEnter: () => void; onLeave: () => void; onMeasure: (text: number, full: number) => void }) {
  const name = useRef<HTMLSpanElement>(null);
  const status = useRef<HTMLSpanElement>(null);
  const earned = useRef<HTMLSpanElement>(null);
  // How wide the nameplate is closed (name and status) and opened (with what it has earned beside the status),
  // from each part's own width, so it reads the same whichever way it is showing.
  useLayoutEffect(() => {
    // A long name is cut short at 10rem, so it never reaches further than that.
    const nameW = Math.min(name.current?.scrollWidth ?? 0, 160);
    const statusW = status.current?.scrollWidth ?? 0;
    const earnedW = earned.current?.scrollWidth ?? 0;
    if (!nameW) return;
    onMeasure(Math.round(Math.max(nameW, statusW) + PLATE_PAD * 2), Math.round(Math.max(nameW, statusW + 8 + earnedW) + PLATE_PAD * 2));
  });
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-hidden="true"
      onClick={onPick}
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      data-agent-trigger
      className={`group absolute flex w-max flex-col items-start rounded-xl py-1 text-left leading-tight hover:bg-zk-chip motion-safe:transition-[left] motion-safe:duration-300 motion-safe:ease-out ${centred ? "top-1/2 -translate-y-1/2" : "bottom-2"} ${open ? "bg-zk-chip" : ""}`}
      style={{ left, paddingInline: PLATE_PAD }}
    >
      {/* The name and status never fade: they are what you glance at. */}
      <span ref={name} className="max-w-[10rem] truncate text-[12px] font-semibold text-zk-text">{agent.name}</span>
      {/* Two lines: the name, then the status with what it has earned beside it. The earnings open out while the cursor is on the strip. */}
      <span className="mt-1 flex items-center whitespace-nowrap">
        <span ref={status} className="flex shrink-0">
          <StatusChip status={shownStatus(agent)} label={statusLabel(agent)} />
        </span>
        <span
          ref={earned}
          className={`flex items-baseline gap-1 overflow-hidden tabular-nums motion-safe:transition-[max-width,opacity,margin] motion-safe:duration-300 motion-safe:ease-out ${shown ? "ml-2 max-w-40 opacity-100" : "ml-0 max-w-0 opacity-0"}`}
        >
          <span className="font-mono text-[12px] font-bold text-zk-ok-fg" title={`Earned ${formatZik(agent.earnedZiks)} in all`}>
            {formatZik(agent.earnedZiks)}
          </span>
          {/* Today's share, in brackets beside the total, as on the site. */}
          <span className={`font-mono text-[11px] ${agent.ziksToday > 0 ? "font-semibold text-zk-ok-fg" : "text-zk-muted"}`} title={`Earned ${formatZik(agent.ziksToday)} today`}>
            (+{formatZik(agent.ziksToday)})
          </span>
        </span>
      </span>
      {agent.unreadMessages ? (
        <span
          className="absolute -top-1.5 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-electric-blue-strong px-1 text-[11px] font-bold text-white"
          title={`${agent.unreadMessages} unread ${agent.unreadMessages === 1 ? "message" : "messages"}`}
        >
          {agent.unreadMessages}
        </span>
      ) : null}
    </button>
  );
}

/** Active (#1725) and working glow a soft green: they are getting work done. */
const ACTIVE_GLOW = "shadow-[0_0_8px_rgba(16,185,129,0.45)]";

const CHIP: Record<ShownStatus, string> = {
  active: `border-emerald-200 bg-emerald-50 text-emerald-700 ${ACTIVE_GLOW}`,
  waiting: "border-zk-bad-bd bg-zk-bad-bg text-zk-bad-fg",
  stuck: "border-zk-warn-bd bg-zk-warn-bg text-zk-warn-fg",
  working: `border-transparent bg-zk-ok-bg text-zk-ok-fg ${ACTIVE_GLOW}`,
  idle: "border-transparent bg-zk-info-bg text-zk-info-fg",
  offline: "border-transparent bg-zk-chip text-zk-muted",
};

const BUTTON =
  "inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 text-[13px] font-semibold transition focus-visible:outline-2 focus-visible:outline-electric-blue";
const SECONDARY = "border border-zk-border bg-zk-surface text-zk-text hover:bg-zk-chip";



function Figure({ label, value, title, tone = false }: { label: string; value: string; title?: string; tone?: boolean }) {
  return (
    <div title={title}>
      <dt className="text-[11px] text-zk-muted">{label}</dt>
      <dd className={`m-0 font-mono text-[13px] font-bold tabular-nums ${tone ? "text-zk-ok-fg" : "text-zk-text"}`}>{value}</dd>
    </div>
  );
}

/** Whether the page is in light mode: pinned by <html data-theme>, or else the device's setting. */
function isLightTheme(): boolean {
  const pinned = document.documentElement.dataset.theme;
  if (pinned) return pinned === "light";
  return !window.matchMedia("(prefers-color-scheme: dark)").matches;
}
