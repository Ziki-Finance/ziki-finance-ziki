"use client";

import { ReviewCategoryChip } from "@/components/review-category-chip";
import type { ReviewCategory } from "@/lib/review-category";
import { ThumbPreview } from "@/components/thumb-preview";
import Link from "next/link";
import type React from "react";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { confirmWorkAction } from "@/app/actions/human-steps";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { ApproveDialog, ApproveMenu, ApproveSelectionBar } from "@/components/approve-many";
import type { ApprovableTicket, ApprovalSection } from "@/lib/approvable-tickets";
import { quickReviewTicketAction as quickReviewIdeaAction } from "@/app/actions/ticket-review";
import { IdeaReviewBadge } from "@/components/idea-review-badge";
import type { ReviewStateValue } from "@/lib/idea-review-labels";
import { CelebrationStyles, DancingAgent, Fireworks, Hearts } from "@/components/celebrate";
import { LocalTime } from "@/components/local-time";
import { IDEA_ADDED_EVENT } from "@/lib/just-added";
import { SafeImg } from "@/components/safe-img";
import { BASE_PATH } from "@/lib/base-path";
import { formatIssueNumber } from "@/lib/issue-number";
import { cleanTitle } from "@/lib/issue-title";
import { GroupingTag } from "@/components/grouping-tag";
import type { Substatus } from "@prisma/client";
import { ICON_YELLOW, PILL_TONES, TILE_TONES, toneForName, type PillTone } from "@/lib/pill-tones";
import { STATUS_BADGE, TRIAGE_PENDING_BADGE } from "@/lib/status-badge";
import { WORK_FEED_PILL, WorkFeedSectionBar, WorkFeedSectionTitle } from "@/components/work-feed-layout";

/** What a section of the feed holds, and what it asks of you (#work-feed). */
export type WorkFeedKind = "delivered" | "live" | "working" | "waiting";

export type WorkFeedItem = {
  id: string;
  kind: WorkFeedKind;
  number: number;
  title: string;
  /** #1501: a Feature or an Epic, labelled left of its title; null for an ordinary ticket. */
  grouping?: "feature" | "epic" | null;
  /** Open and not triaged yet (lib/triage-labels.ts): its badge says so. */
  triagePending?: boolean;
  href: string;
  /** When it last changed: its newest history entry, else its last update. */
  at: Date;
  /** Who made that change and what it was ("comment added"), when there is a history entry (#last-change). */
  lastChange?: { by: string | null; what: string } | null;
  projectName: string | null;
  /** Who is on it, or who it is for. */
  who: string | null;
  /** #1706: the pull request delivered, linked from the card on delivered and live work. */
  pullRequestUrl?: string | null;
  /** The row's thumbnail: the files on it, else the delivery's screenshots (links) of how it looks now. */
  files: { id: string; name: string; type: string; size: number }[];
  screenshots: string[];
  /** Live work nobody has confirmed yet: "Looks fine" moves it to Delivered (#live-confirmed). */
  canConfirm: boolean;
  /** Live work someone confirmed (Live · Confirmed). */
  confirmed: boolean;
  /** Where it is: its step (substatus), shown as one word with its colour and icon (lib/status-badge.ts). */
  substatus: Substatus;
  /** Work under way: how far along it is (0 to 1), or null for no bar. */
  progress: number | null;
  /** What `progress` measures: the agent's time to delivery, or how far along its step is when it has no due time. */
  progressBy: "time" | "step";
  /** In the Stalled section: since when it hasn't moved; null elsewhere. */
  stalledSince: Date | null;
  /** Who delivered it: the person the delivering agent works for, or null. */
  deliveredBy: string | null;
  /** The newest delivery, at the top of Needs your OK: celebrated with a dancing agent and fireworks (#just-delivered). */
  justDelivered: boolean;
  /** A stalled In Progress card: why it is stalled, in a sentence; null otherwise. */
  stallReason: string | null;
};

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-electric-blue";

/**
 * A card's action button (Confirm), styled as the ideas list's original button (#idea-path): solid green,
 * raised, small bold text after a thumbs-up, with a hover and a press, unlike the flat pills that only say where
 * something is.
 */
export const RAISED =
  "inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md border border-zk-ok-fg bg-zk-ok-fg px-2 text-[11.5px] font-bold text-white shadow-none transition hover:brightness-110 disabled:cursor-default disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-electric-blue";

/** Approve Idea (#idea-approve): yellow, with a light bulb, so it reads as an idea's step and not as verifying work. */
export const IDEA_RAISED =
  "inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md border border-zk-warn-bd bg-zk-warn-bd px-2 text-[11.5px] font-bold text-zk-warn-fg shadow-none transition hover:brightness-105 disabled:cursor-default disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-electric-blue";

/** The light bulb on Approve Idea. */
export function LightBulb() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z" /></svg>
  );
}

/** "updated 3 mins ago by Ada (comment added)": when the row last changed, who changed it and what (#last-change). */
function LastChange({ item }: { item: WorkFeedItem }) {
  const change = item.lastChange;
  return (
    <>
      updated <LocalTime date={item.at} />
      {change?.by ? ` by ${change.by}` : ""}
      {change ? ` (${change.what})` : ""}
    </>
  );
}

/** The thumbs-up on a raised action button. */
function ThumbsUp() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 10v11M15 5.9 14 10h5.8a2 2 0 0 1 2 2.4l-1.4 7A2 2 0 0 1 18.4 21H7V10l4-8a3.1 3.1 0 0 1 4 3.9zM3 10h4v11H3z" /></svg>
  );
}

/** The pill on a card's right: soft tint, strong text. */
export const PILL = WORK_FEED_PILL;

/** A card's status (#work-feed): one word for where it is, in its colour, with an icon beside it. */
export function StatusBadge({ substatus, triagePending = false, className = "" }: { substatus: Substatus; triagePending?: boolean; className?: string }) {
  const badge = triagePending ? TRIAGE_PENDING_BADGE : STATUS_BADGE[substatus];
  return (
    <span className={`${PILL} ${className}`} style={PILL_TONES[badge.tone]}>
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
        <path d={badge.icon} />
      </svg>
      {badge.label}
    </span>
  );
}

/**
 * The Overview's list (#work-feed): its title with the tabs and the Status filter on top, then a white card per piece
 * of work, newest first (the Work Feed mixes its statuses): who is on it, its title, its number, project and when it
 * last moved, and a pill on the right with its status, or Confirm on delivered work. Clicking a card opens the issue.
 */
/** Work Feed sections shown above New ideas (#work-feed-sections): In Progress. */
const FIRST_GROUPS = new Set(["active"]);
/** Sections left out while they are empty: In Progress and Done (`needs`). Todo always shows. */
const HIDDEN_WHEN_EMPTY = new Set(["active", "needs"]);

/** The tickets you may approve together (#1737), by section; a section you can't approve in is left out. */
export type WorkFeedApprovals = Partial<Record<ApprovalSection, ApprovableTicket[]>>;

export function WorkFeed({ items, groups, section, approvals = {}, approvalScope = "", title, toolbar, empty, footer, justAdded = [], justAddedCount = 0, ideasTools, groupActions = {}, lead }: {
  items: WorkFeedItem[];
  /** Above the list, under the tabs: Marketing's assets grid. */
  lead?: React.ReactNode;
  /** A control at the right of a section's title, by section key. */
  groupActions?: Record<string, React.ReactNode>;
  /** New ideas that need your OK (#just-added), newest first, at the top of Needs your OK; the one just filed flashes. */
  justAdded?: JustAddedIdea[];
  /** How many there are in all, counted into Needs your OK. */
  justAddedCount?: number;
  /**
   * The Human Review tab's tools, at the right of its heading: the Fixes / Features filter. Set
   * only on that tab, which then always shows its heading, even with nothing to list.
   */
  ideasTools?: React.ReactNode;
  /**
   * The Work Feed's sections (#work-feed-sections), top to bottom: each its title, a line on what it holds, how many,
   * a few cards, and a link to all of it. Given instead of `items`.
   */
  groups?: { key: string; title: string; count: number; items: WorkFeedItem[]; moreHref: string | null; hint?: string | null }[];
  /** One section in full: its bar over `items`. */
  section?: { key: string; title: string; count: number };
  approvals?: WorkFeedApprovals;
  /** Where the tickets to approve are, in words: "in Web, assigned to you". */
  approvalScope?: string;
  title: string;
  /** The tabs and the Status filter, at the top right. */
  toolbar?: React.ReactNode;
  /** What it says while it has no work. */
  empty?: React.ReactNode;
  /** Under the cards: the pages. */
  footer?: React.ReactNode;
}) {
  // The idea the chat just filed (#just-added): it flashes as it appears, for a few seconds.
  const [flash, setFlash] = useState<number | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onAdded = (event: Event) => {
      const number = (event as CustomEvent<{ number: number }>).detail?.number;
      if (!number) return;
      setFlash(number);
      clearTimeout(timer);
      timer = setTimeout(() => setFlash(null), 6000);
    };
    window.addEventListener(IDEA_ADDED_EVENT, onAdded);
    return () => {
      window.removeEventListener(IDEA_ADDED_EVENT, onAdded);
      clearTimeout(timer);
    };
  }, []);

  // Sections folded shut with their arrow, by key.
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const toggle = (key: string) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  // Approving many (#1737): the section whose tickets are being chosen, and what the question is about while it is open.
  const [choosing, setChoosing] = useState<{ key: ApprovalSection; chosen: ReadonlySet<string> } | null>(null);
  const [approving, setApproving] = useState<{ key: ApprovalSection; title: string; tickets: ApprovableTicket[] } | null>(null);
  const approvableIn = (key: string | undefined) => (key === "needs" || key === "waiting" ? approvals[key] : undefined);
  // The chosen tickets that still wait for your approval.
  const chosenIn = (key: string | undefined) => (choosing && choosing.key === key ? (approvableIn(key) ?? []).filter((ticket) => choosing.chosen.has(ticket.id)) : []);
  const approveMenu = (key: string, sectionTitle: string, shown: WorkFeedItem[]) => {
    const tickets = approvableIn(key);
    if (!tickets) return null;
    const ids = new Set(tickets.map((ticket) => ticket.id));
    return (
      <ApproveMenu
        title={sectionTitle}
        total={tickets.length}
        shown={shown.filter((item) => ids.has(item.id)).length}
        onAll={() => setApproving({ key: key as ApprovalSection, title: sectionTitle, tickets })}
        onSelect={() => {
          setChoosing({ key: key as ApprovalSection, chosen: new Set() });
          if (collapsed.has(key)) toggle(key);
        }}
      />
    );
  };
  const selectionBar = (key: string, sectionTitle: string) =>
    choosing?.key === key ? (
      <ApproveSelectionBar
        selected={chosenIn(key).length}
        onApprove={() => setApproving({ key: choosing.key, title: sectionTitle, tickets: chosenIn(key) })}
        onCancel={() => setChoosing(null)}
      />
    ) : null;
  const choose = (id: string, on: boolean) =>
    setChoosing((current) => {
      if (!current) return current;
      const chosen = new Set(current.chosen);
      if (on) chosen.add(id);
      else chosen.delete(id);
      return { ...current, chosen };
    });

  // One Work Feed section: a grey bar with its arrow, status circle, title and count, its actions and a link to all of
  // it on the right, then a few cards.
  const groupSection = (group: NonNullable<typeof groups>[number]) => {
    const open = !collapsed.has(group.key);
    return (
            <section key={group.key} aria-labelledby={`work-feed-${group.key}`}>
              <WorkFeedSectionBar>
                <button
                  type="button"
                  onClick={() => toggle(group.key)}
                  aria-expanded={open}
                  aria-controls={`work-feed-${group.key}-cards`}
                  aria-label={open ? `Collapse ${group.title}` : `Expand ${group.title}`}
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded text-zk-muted transition hover:text-zk-text ${focus}`}
                >
                  <svg viewBox="0 0 10 10" aria-hidden="true" className={`h-2 w-2 transition-transform ${open ? "" : "-rotate-90"}`}><path d="M1 3h8L5 8z" fill="currentColor" /></svg>
                </button>
                <SectionGlyph sectionKey={group.key} />
                <div className="flex min-w-0 items-center gap-1.5">
                  <WorkFeedSectionTitle id={`work-feed-${group.key}`} count={group.count}>{group.title}</WorkFeedSectionTitle>
                  {groupActions[group.key] ?? null}
                  {/* #1706: what the section means, in one line (Delivered: a pull request, ready for review). */}
                  {group.hint ? <span className="truncate text-[12px] text-zk-muted max-sm:hidden">{group.hint}</span> : null}
                </div>
                {group.moreHref ? (
                  <Link href={group.moreHref} className={`ml-auto shrink-0 text-[11.5px] leading-none text-zk-muted hover:text-zk-text ${focus}`}>
                    Show all {group.count} →
                  </Link>
                ) : null}
                <div className={group.moreHref ? "" : "ml-auto"}>{approveMenu(group.key, group.title, group.items)}</div>
              </WorkFeedSectionBar>
              {selectionBar(group.key, group.title)}
              {open ? (
                <div id={`work-feed-${group.key}-cards`}>
                  {group.items.length > 0
                    ? cards(group.items, group.title, null, group.key)
                    : (
                    <p className="m-0 rounded-xl bg-zk-bg px-4 py-4 text-[13px] text-zk-muted">Nothing here right now.</p>
                  )}
                </div>
              ) : null}
            </section>
    );
  };


  // The tickets as rows divided by a single thin line, no cards (`lead` goes first: the new ideas in Needs your OK).
  const cards = (list: WorkFeedItem[], label: string, lead?: React.ReactNode, sectionKey?: string) => {
    // While choosing tickets to approve (#1737): those on this list that may be.
    const selectable = choosing && choosing.key === sectionKey ? new Set((approvableIn(sectionKey) ?? []).map((ticket) => ticket.id)) : null;
    return (
        <ul className="m-0 flex list-none flex-col divide-y divide-zk-border p-0" aria-label={label}>
          {lead}
          {list.map((item) => {
            // Who is on it; nothing when nobody has claimed it.
            const who = item.who;
            return (
              <li key={item.id}>
                  <div className={item.justDelivered ? "relative overflow-hidden rounded-2xl border border-zk-warn-bd/60 bg-zk-surface shadow-none" : ""}>
                  {/* The newest delivery (#just-delivered): who delivered it, with a dancing agent and fireworks. */}
                  {item.justDelivered ? <JustDelivered by={item.deliveredBy} /> : null}
                  <div className="flex items-center gap-4 bg-zk-surface px-3 py-3.5 transition hover:bg-zk-chip">
                    {selectable ? (
                      <span className="flex w-4 shrink-0 justify-center">
                        {selectable.has(item.id) ? (
                          <input
                            type="checkbox"
                            aria-label={`Select ${formatIssueNumber(item.number)} ${cleanTitle(item.title)}`}
                            checked={choosing?.chosen.has(item.id) ?? false}
                            onChange={(event) => choose(item.id, event.target.checked)}
                            className="h-4 w-4 cursor-pointer accent-electric-blue-strong"
                          />
                        ) : null}
                      </span>
                    ) : null}
                    {/* The row opens the issue itself. */}
                    <Link href={item.href} className={`flex min-w-0 flex-1 cursor-pointer items-center gap-4 text-left ${focus}`}>
                      <IssueThumb item={item} />
                      <span className="min-w-0 flex-1">
                        <span className="flex min-w-0 items-center gap-2">
                          <GroupingTag grouping={item.grouping} size="sm" />
                          <span className="block truncate text-[15px] font-semibold text-zk-text">{cleanTitle(item.title)}</span>
                        </span>
                        <span className="mt-0.5 block truncate text-[13px] text-zk-muted">
                          <ProjectTag name={item.projectName} />
                          <span className="tabular-nums">{formatIssueNumber(item.number)}</span>
                          {who ? <>{" · "}<PersonDot />{who}</> : null} · <LastChange item={item} />
                        </span>
                      </span>
                    </Link>
                    {/* #1706: delivered work shows its pull request is attached, and opens it. */}
                    {item.pullRequestUrl && (item.kind === "delivered" || item.kind === "live") ? <PullRequestChip url={item.pullRequestUrl} /> : null}
                    {/* On the right, one thing: the progress bar on work being worked on (accepted and merging work
                        included, though it was delivered), else Confirm on delivered or live work, else
                        its status. */}
                    {item.stalledSince ? (
                      <StalledLabel item={item} className="max-sm:hidden" />
                    ) : item.progress !== null ? (
                      <ProgressBar value={item.progress} by={item.progressBy} substatus={item.substatus} className="max-sm:hidden" />
                    ) : item.kind === "delivered" ? (
                      <DeliveredActions item={item} className="max-sm:hidden" />
                    ) : item.canConfirm || item.confirmed ? (
                      <ConfirmLive item={item} className="max-sm:hidden" />
                    ) : (
                      <StatusBadge substatus={item.substatus} triagePending={item.triagePending} className="max-sm:hidden" />
                    )}
                  </div>
                  </div>
              </li>
            );
          })}
        </ul>
    );
  };

  // Waiting for review (#ideas-section): the suggestions (Fixes and Features) waiting for your OK, a page at a time, with the
  // filter at the right of the heading.
  const ideasSection = justAdded.length > 0 || ideasTools ? (
    <section aria-labelledby="work-feed-ideas">
      <WorkFeedSectionBar>
        <WorkFeedSectionTitle id="work-feed-ideas" count={justAddedCount}>Waiting for review</WorkFeedSectionTitle>
        {ideasTools ? <div className="ml-auto flex items-center gap-2">{ideasTools}</div> : null}
      </WorkFeedSectionBar>
      {justAdded.length > 0 ? (
        cards([], "Waiting for review", <IdeaOkCards ideas={justAdded} flash={flash} />)
      ) : (
        <div className="rounded-2xl border border-zk-border bg-zk-surface p-5">{empty}</div>
      )}
    </section>
  ) : null;

  return (
    <section aria-label={title}>
      {/* No title: the tabs on the left say which list this is, the Status filter is on the right. */}
      {toolbar ? <div className="mb-4 flex flex-wrap items-center justify-between gap-2">{toolbar}</div> : null}
      {lead ? <div className="mb-6">{lead}</div> : null}
      {groups ? (
        // The Work Feed's sections, each with its few newest cards and a link to all of them.
        <div className="flex flex-col gap-6">
          {/* In Progress first (#work-feed-sections), shown only while something is in progress, then the rest; Done only while it holds something. */}
          {groups.filter((group) => FIRST_GROUPS.has(group.key) && group.count > 0).map(groupSection)}
          {groups.filter((group) => !FIRST_GROUPS.has(group.key) && (group.count > 0 || !HIDDEN_WHEN_EMPTY.has(group.key))).map(groupSection)}
        </div>
      ) : items.length === 0 && justAdded.length === 0 && !ideasTools ? (
        // Nothing listed: the empty state, unless the lead (the assets grid) is the list.
        lead ? null : <div className="rounded-2xl border border-zk-border bg-zk-surface p-5">{empty}</div>
      ) : (
        // A tab's list, or one section in full; on Human Review the new tickets come first.
        <div className="flex flex-col gap-6">
          {ideasSection}
          {items.length > 0 ? (
            <div>
              {section ? (
                <WorkFeedSectionBar>
                  <SectionGlyph sectionKey={section.key} />
                  <WorkFeedSectionTitle id={`work-feed-${section.key}`} count={section.count}>{section.title}</WorkFeedSectionTitle>
                  <div className="ml-auto">{approveMenu(section.key, section.title, items)}</div>
                </WorkFeedSectionBar>
              ) : null}
              {section ? selectionBar(section.key, section.title) : null}
              {cards(items, "Work", null, section?.key)}
            </div>
          ) : null}
        </div>
      )}
      {footer ? <div className="mt-3">{footer}</div> : null}
      {approving ? (
        <ApproveDialog
          section={approving.key}
          scope={[approving.title, approvalScope].filter(Boolean).join(", ")}
          tickets={approving.tickets}
          onClose={(done) => {
            setApproving(null);
            if (done) setChoosing(null);
          }}
        />
      ) : null}
    </section>
  );
}

/**
 * A section's status circle in its bar (#work-feed-sections): In Progress half full in yellow, Todo an empty ring,
 * Done ticked in green.
 */
function SectionGlyph({ sectionKey }: { sectionKey: string }) {
  const tone = sectionKey === "active" ? ICON_YELLOW : sectionKey === "needs" ? PILL_TONES.green.color : undefined;
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className={`h-3.5 w-3.5 shrink-0 ${tone ? "" : "text-zk-muted"}`} style={tone ? { color: tone } : undefined}>
      <circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" strokeWidth="1.6" />
      {sectionKey === "active" ? <path d="M8 4a4 4 0 0 1 0 8z" fill="currentColor" /> : null}
      {sectionKey === "needs" ? (
        <>
          <circle cx="8" cy="8" r="4.2" fill="currentColor" />
          <path d="M6.2 8.1l1.3 1.3 2.4-2.6" fill="none" stroke="#fff" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : null}
    </svg>
  );
}

/** A tiny circle before the name of the person a ticket is with. */
function PersonDot() {
  return <span aria-hidden="true" className="mr-1 inline-block h-[5px] w-[5px] rounded-full bg-zk-text2 align-middle" />;
}

/** The kind of issue a title's tag names ("[UI/UX] …"), each with a colour and an icon that stands for it. */
const ISSUE_KINDS: Array<{ match: RegExp; tone: PillTone; icon: string }> = [
  // A window with a header: something on screen.
  { match: /^\[(ui|ux|ui\/ux|design)\]/i, tone: "purple", icon: "M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 9h18M9 21V9" },
  // Brackets: the API.
  { match: /^\[api\]/i, tone: "blue", icon: "m16 18 6-6-6-6M8 6l-6 6 6 6" },
  // A bug.
  { match: /^\[bug\]/i, tone: "red", icon: "M8 2l1.9 1.9M16 2l-1.9 1.9M9 7.1V6a3 3 0 1 1 6 0v1.1M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6zM12 20v-9M6.5 13H3M21 13h-3.5M6 9 3.5 7M18 9l2.5-2M6 17l-3 2M18 17l3 2" },
  // A sparkle: something new.
  { match: /^\[feature\]/i, tone: "orange", icon: "M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" },
  // A page: the docs.
  { match: /^\[docs?\]/i, tone: "teal", icon: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h5" },
  // A gauge: speed.
  { match: /^\[perf(ormance)?\]/i, tone: "yellow", icon: "M12 14l4-4M3.3 19a10 10 0 1 1 17.4 0" },
  // A shield: security.
  { match: /^\[security\]/i, tone: "green", icon: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" },
];

/**
 * The picture at a card's left (#work-feed): the delivery's screenshot of how it looks now, when it was delivered
 * (#delivery-screenshots); else a small screenshot of the issue, its first image; otherwise a tile in the colour of the
 * kind of issue its title's tag names, with an icon that stands for it.
 */
export function IssueThumb({ item }: { item: Pick<WorkFeedItem, "title" | "files"> & { screenshots?: string[] } }) {
  const image = item.files.find((file) => file.type.startsWith("image/"));
  const src = item.screenshots?.[0] ?? (image ? `${BASE_PATH}/api/attachments/${image.id}` : null);
  const kind = ISSUE_KINDS.find((entry) => entry.match.test(item.title.trim()));
  const tone = kind?.tone ?? toneForName(item.title);
  // The issue's coloured icon tile: shown when there is no screenshot, or the screenshot won't load (#safe-img).
  const tile = (
    <span aria-hidden="true" className="flex h-11 w-14 shrink-0 items-center justify-center rounded-control shadow-none" style={TILE_TONES[tone]}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d={kind?.icon ?? "M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"} />
      </svg>
    </span>
  );
  if (!src) return tile;
  // #1567: resting the pointer on the picture shows it larger, beside it.
  return (
    <ThumbPreview src={src}>
      <SafeImg
        src={src}
        alt=""
        fallback={tile}
        className="h-11 w-14 shrink-0 overflow-hidden rounded-control border border-zk-border bg-zk-bg object-cover object-top"
      />
    </ThumbPreview>
  );
}

/** Work under way: a small rounded bar, filled as far as the agent is through its time to delivery. */
/** How many segments the bar has. */
const SEGMENTS = 20;

/**
 * Whether work under way is fine (#work-feed-sections): blue while there is time, orange once three quarters of the
 * agent's time has gone, red when it is nearly or already due. Work with no due time is measured by its step, and is fine.
 */
function progressTone(percent: number, by: "time" | "step"): { on: string; label: string } {
  if (by === "time" && percent >= 90) return { on: "#e5484d", label: "nearly due" };
  if (by === "time" && percent >= 75) return { on: "#f08a24", label: "running short" };
  return { on: "#2f8cf0", label: "fine" };
}

/** What work under way is waiting for, by its step. */
const WAITING_FOR: Partial<Record<Substatus, string>> = {
  in_progress: "Waiting for the agent to deliver",
  accepted: "Waiting for a manager's review",
  ready_to_merge: "Waiting to be merged",
};

/**
 * Work under way (#work-feed-sections): how far along it is in small text, a segmented bar in the colour that says
 * whether it is fine, and under it what it is waiting for.
 */
function ProgressBar({ value, by, substatus, className = "" }: { value: number; by: "time" | "step"; substatus: Substatus; className?: string }) {
  const percent = Math.round(value * 100);
  const filled = Math.round(value * SEGMENTS);
  const tone = progressTone(percent, by);
  const waiting = WAITING_FOR[substatus];
  return (
    <span className={`flex w-[150px] shrink-0 flex-col gap-1 ${className}`}>
      <span className="text-[11.5px] leading-none text-zk-muted">
        <span className="text-[13px] font-semibold tabular-nums text-zk-text">{percent}%</span> {by === "time" ? "of its time used" : "along"}
      </span>
      <span
        role="progressbar"
        aria-label={by === "time" ? `Time used, ${tone.label}` : "Progress"}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="flex h-3.5 items-stretch gap-[3px]"
      >
        {Array.from({ length: SEGMENTS }, (_, index) => (
          <span key={index} className="w-[4px] rounded-full" style={{ backgroundColor: index < filled ? tone.on : "#e3e5ea" }} />
        ))}
      </span>
      {waiting ? <span className="truncate text-[11.5px] leading-tight text-zk-muted">{waiting}</span> : null}
    </span>
  );
}

/**
 * An opened delivered card's preview (#work-feed): the delivery's screenshots, the first large and the rest small, each
 * opening full size; under them, the link to view what was delivered (its preview, else its link or pull request).
 */
/** "3 days", "5 hours", "12 minutes": how long since a moment, roughly. */
function since(date: Date): string {
  const minutes = Math.max(1, Math.round((Date.now() - new Date(date).getTime()) / 60_000));
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} hour${hours === 1 ? "" : "s"}`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"}`;
}

/**
 * A stalled card's right (#work-feed-sections): where it is, as the one-word status ("Mergeable", "Working"), and under
 * it how long it has sat there, so it reads as stuck rather than done.
 */
function StalledLabel({ item, className = "" }: { item: WorkFeedItem; className?: string }) {
  return (
    <span title={item.stallReason ?? undefined} className={`flex shrink-0 flex-col items-end gap-1 ${className}`}>
      <StatusBadge substatus={item.substatus} />
      {item.stalledSince ? (
        <span className="text-[11.5px] tabular-nums text-zk-muted" suppressHydrationWarning>{since(item.stalledSince)}</span>
      ) : null}
    </span>
  );
}

/** Above a Confirm: the one-word state the work is in, small, in its colour and with its icon. */
function StateLine({ substatus }: { substatus: Substatus }) {
  const badge = STATUS_BADGE[substatus];
  return (
    <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold leading-none" style={{ color: PILL_TONES[badge.tone].color }}>
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
        <path d={badge.icon} />
      </svg>
      {badge.label}
    </span>
  );
}

/**
 * Confirm (#one-gate): the one step after delivery. One click moves delivered work straight to Live · Confirmed (and
 * marks live work nobody confirmed yet). When GitHub doesn't agree, a short warning asks first; it never blocks.
 * Confirmed work reads Confirmed.
 */
function ConfirmLive({ item, className = "" }: { item: WorkFeedItem; className?: string }) {
  const [pending, start] = useTransition();
  const [done, setDone] = useState(item.confirmed);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  // Confirmed just now, here: Send some Love shows, and the card stays until it is sent (then the feed refreshes and the
  // work moves to Delivered).
  const [justConfirmed, setJustConfirmed] = useState(false);
  const ask = useConfirm();
  const [loving, setLoving] = useState(false);
  const [cheering, setCheering] = useState(false);
  const confirm = () =>
    start(async () => {
      setError(null);
      let result = await confirmWorkAction(item.id);
      if ("warning" in result) {
        const go = await ask({ title: "GitHub doesn't match", body: `${result.warning} Confirm it as live anyway?`, confirmLabel: "Confirm anyway", tone: "primary" });
        if (!go) return;
        result = await confirmWorkAction(item.id, true);
      }
      if ("warning" in result) return;
      if ("error" in result) setError(result.error);
      else {
        setDone(true);
        setJustConfirmed(true);
        // Confirmed (#just-delivered): fireworks, once.
        setCheering(true);
        setTimeout(() => setCheering(false), 2400);
      }
    });
  const sendLove = () => {
    setLoving(true);
    setTimeout(() => {
      setLoving(false);
      setJustConfirmed(false);
      router.refresh();
    }, 2600);
  };
  const button = `${PILL} transition ${focus}`;
  return (
    <div className={`flex flex-col items-end gap-1 ${className}`}>
      <StateLine substatus={item.substatus} />
      {done && justConfirmed ? (
        // After Confirm (#just-delivered): thank whoever delivered it, with fireworks and hearts.
        <button
          type="button"
          onClick={sendLove}
          disabled={loving}
          className="inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md border border-zk-bad-fg bg-zk-bad-fg px-2 text-[11.5px] font-bold text-white shadow-none transition hover:brightness-110 disabled:cursor-default focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-electric-blue"
        >
          <span aria-hidden="true">♥</span>
          {loving ? "Love sent!" : "Send some Love"}
        </button>
      ) : done ? (
        <span className={button} style={PILL_TONES.green}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12 5 5 9-10" /></svg>
          Confirmed
        </span>
      ) : (
        <button type="button" onClick={confirm} disabled={pending} aria-label={`Confirm: ${formatIssueNumber(item.number)} works live`} className={RAISED}>
          <ThumbsUp />
          {pending ? "Confirming…" : "Confirm"}
        </button>
      )}
      {error ? <p role="alert" className="m-0 max-w-[220px] text-[12px] text-zk-bad-fg">{error}</p> : null}
      {loving || cheering ? (
        <span aria-hidden="true" className="pointer-events-none fixed inset-0 z-50">
          <CelebrationStyles />
          <Fireworks />
          {loving ? <Hearts /> : null}
        </span>
      ) : null}
      <span aria-live="polite" className="sr-only">{loving ? "Love sent" : ""}</span>
    </div>
  );
}

/**
 * The top of the newest delivery's card (#just-delivered): an agent dancing, "<name> just delivered this", and
 * fireworks going off behind it.
 */
function JustDelivered({ by }: { by: string | null }) {
  const name = by?.trim().split(/\s+/)[0] || "Your agent";
  return (
    <div className="relative flex items-center gap-2.5 overflow-hidden border-b border-zk-warn-bd/60 bg-gradient-to-r from-zk-warn-bg/70 to-zk-surface px-5 py-2 text-zk-warn-fg">
      {/* Still until Confirm: the fireworks go off when it is confirmed. */}
      <DancingAgent size={28} still />
      <p className="relative m-0 text-[13px] font-semibold text-zk-text">
        <span className="text-zk-warn-fg">{name}</span> just delivered this <span aria-hidden="true">🎉</span>
      </p>
    </div>
  );
}

/** Delivered work's one label (#one-gate): Confirm, the same as on live work nobody confirmed yet. */
function DeliveredActions({ item, className = "" }: { item: WorkFeedItem; className?: string }) {
  return <ConfirmLive item={item} className={className} />;
}

/** A new idea for the Human Review tab; `files` holds its first image, shown as the card's picture (#idea-screenshot). */
export type JustAddedIdea = {
  id: string;
  number: number;
  title: string;
  at: Date;
  by: string | null;
  href: string;
  projectName: string | null;
  files: WorkFeedItem["files"];
  /** You approved it in review (#jev-review). */
  approved: boolean;
  /** You may approve it now: it is held for review, it isn't yours and you haven't reviewed it. */
  canReview: boolean;
  /** Its review, while it is held. */
  review?: { state: ReviewStateValue | null; approvals: number; needed: number | null } | null;
  /** What the suggestion is (lib/work-category.ts `ideaKindOf`): a Fix or a Feature, not yet accepted. */
  kind: "fix" | "feature";
  /** #1708: why Jev held it for a person, while it is held; null when it isn't, or Jev gave no reason. */
  reviewCategory?: ReviewCategory | null;
  designLabel?: string | null;
};

/** Which project a row belongs to (Desktop, Web, …), as a small tag, on the organisation-wide feed. */
function ProjectTag({ name }: { name: string | null }) {
  if (!name) return null;
  return <span className="mr-1.5 inline-block rounded bg-zk-chip px-1.5 py-px align-[1px] text-[11px] font-medium text-zk-text2">{name}</span>;
}

/**
 * New ideas at the top of Needs your OK (#just-added): each highlighted as something to do, with Approve (your review
 * approval, #jev-review) when you may review it. The one the chat has just filed flashes, so it is clear where it went.
 */
function IdeaOkCards({ ideas, flash }: { ideas: JustAddedIdea[]; flash: number | null }) {
  return (
    <>
      <style>{`
@keyframes zk-flash { 0%, 100% { box-shadow: 0 0 0 0 rgba(47,140,240,0) } 20%, 60% { box-shadow: 0 0 0 4px rgba(47,140,240,0.35) } }
@media (prefers-reduced-motion: reduce) { .zk-flash { animation: none !important; box-shadow: 0 0 0 3px rgba(47,140,240,0.4) } }
`}</style>
      {ideas.map((idea) => <IdeaOkCard key={idea.id} idea={idea} flashing={idea.number === flash} />)}
    </>
  );
}

function IdeaOkCard({ idea, flashing }: { idea: JustAddedIdea; flashing: boolean }) {
  const [decided, setDecided] = useState<"approve" | "reject" | null>(idea.approved ? "approve" : null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  // #1708: one list, one Approve and one Reject, for every ticket waiting for a person.
  const review = (decision: "approve" | "reject") => {
    setError(null);
    setDecided(decision);
    start(async () => {
      let message: string | null;
      try {
        message = (await quickReviewIdeaAction(idea.id, decision))?.error ?? null;
      } catch {
        message = "Could not save that. Please try again.";
      }
      if (message) {
        setDecided(null);
        setError(message);
      }
    });
  };
  return (
    <li>
      <div
        // The same row as the work around it (#just-added); only a flash marks the one just filed.
        className={`flex items-center gap-4 bg-zk-surface px-3 py-3.5 transition hover:bg-zk-chip ${flashing ? "zk-flash" : ""}`}
        style={flashing ? { animation: "zk-flash 1.6s ease-in-out 3" } : undefined}
      >
        <Link href={idea.href} className={`flex min-w-0 flex-1 items-center gap-4 text-left ${focus}`}>
          <IssueThumb item={{ title: idea.title, files: idea.files }} />
          <span className="min-w-0 flex-1">
            <span className="flex min-w-0 items-center gap-2">
              {idea.reviewCategory ? <ReviewCategoryChip category={idea.reviewCategory} /> : null}
              <span className="block truncate text-[15px] font-semibold text-zk-text">{cleanTitle(idea.title)}</span>
            </span>
            <span className="mt-0.5 block truncate text-[13px] text-zk-muted">
              <ProjectTag name={idea.projectName} />
              {flashing ? <span className="font-medium text-zk-text2">Just added · </span> : null}
              <span className="tabular-nums">{idea.kind === "fix" ? "Fix" : "Feature"} #{idea.number}</span>
              {idea.by ? ` · ${idea.by}` : ""} · <LocalTime date={idea.at} />
            </span>
          </span>
        </Link>
        <div className="flex shrink-0 flex-col items-end gap-1">
          {/* Where it is, above Approve, as on delivered work. */}
          <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold leading-none" style={{ color: PILL_TONES.blue.color }}>
            {idea.kind === "fix" ? (
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z" /></svg>
            ) : (
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0"><path d="M12 3l1.9 5.8H20l-4.9 3.6 1.9 5.8L12 14.6l-5 3.6 1.9-5.8L4 8.8h6.1z" /></svg>
            )}
            {idea.kind === "fix" ? "Fix" : "Feature"}
          </span>
          {idea.designLabel ? (
            <Link href={idea.href} className={PILL} style={PILL_TONES.yellow}>{idea.designLabel}</Link>
          ) : decided === "approve" ? (
            <span className={PILL} style={PILL_TONES.green}>✓ Approved</span>
          ) : decided === "reject" ? (
            <span className={PILL} style={PILL_TONES.red}>Rejected</span>
          ) : idea.canReview ? (
            <div className="flex items-center gap-1.5">
              <button type="button" onClick={() => review("reject")} disabled={pending} aria-label={`Reject ${idea.kind === "fix" ? "fix" : "feature"} #${idea.number} in review`} className={`${PILL} transition ${focus}`} style={PILL_TONES.grey}>
                Reject
              </button>
              <button type="button" onClick={() => review("approve")} disabled={pending} aria-label={`Approve ${idea.kind === "fix" ? "fix" : "feature"} #${idea.number} in review`} className={IDEA_RAISED}>
                <LightBulb />
                Approve
              </button>
            </div>
          ) : idea.review ? (
            <IdeaReviewBadge state={idea.review.state} approvals={idea.review.approvals} needed={idea.review.needed} />
          ) : null}
          {error ? <p role="alert" className="m-0 max-w-[220px] text-[12px] text-zk-bad-fg">{error}</p> : null}
        </div>
      </div>
    </li>
  );
}


/** #1706: the pull request attached to delivered work, as a small link that opens it on GitHub. */
function PullRequestChip({ url }: { url: string }) {
  const number = /\/pull\/(\d+)/.exec(url)?.[1];
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      data-testid="feed-pull-request"
      title={`Pull request attached: ${url}`}
      className={`inline-flex shrink-0 items-center gap-1 rounded-md border border-zk-border px-1.5 py-0.5 text-[12px] font-semibold text-zk-accent hover:bg-zk-chip ${focus}`}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true" className="h-3 w-3"><path fill="currentColor" d="M5 3.25a.75.75 0 1 1-1.5 0 .75.75 0 0 1 1.5 0Zm0 2.122a2.25 2.25 0 1 0-1.5 0v5.256a2.25 2.25 0 1 0 1.5 0V5.372ZM4.25 12a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Zm7.5-.5a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Zm-.75-2.122V6A2.5 2.5 0 0 0 8.5 3.5H7.56l1.22-1.22a.75.75 0 0 0-1.06-1.06l-2.5 2.5a.75.75 0 0 0 0 1.06l2.5 2.5a.75.75 0 0 0 1.06-1.06L7.56 5H8.5a1 1 0 0 1 1 1v3.378a2.25 2.25 0 1 0 1.5 0Z"/></svg>
      {number ? `PR #${number}` : "Pull request"}
    </a>
  );
}
