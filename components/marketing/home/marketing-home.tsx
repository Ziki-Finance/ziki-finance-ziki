import type { ReactNode } from "react";
import Link from "next/link";
import { RowAge } from "@/components/issue-row-meta";
import { PILL_TONES, TILE_TONES, toneForName, type PillTone } from "@/lib/pill-tones";
import { marketingPath, type ProjectRef } from "@/lib/project-paths";
import { AddAsset } from "./add-asset";
import { IssueThumb } from "@/components/work-feed";
import { HOME_GROUPS, type HomeAsset, type HomeTaskGroup, type HomeTaskItem, type HomeTaskType, type MarketingHomeData } from "./model";
import { GAP, PANEL, TOOL_BUTTON, TOOL_BUTTON_ON } from "@/lib/ui-style";

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-electric-blue";
const chip = `inline-flex min-h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium transition ${focus}`;
/** The spreadsheet grid's header cells, body cells and solid pills. */
export const HEAD = "h-9 border-b border-r border-zk-border px-3 text-left text-[12.5px] font-medium text-zk-text2 last:border-r-0";
export const CELL = "border-b border-r border-zk-divider px-3 py-2 align-middle last:border-r-0";
export const PILL = "inline-flex max-w-full items-center truncate rounded-full px-2.5 py-0.5 text-[12px] font-semibold text-white";
/** Cards are flat: a thin line, no shadow. */
const LIFT = "";

/** Each group's colour, from the pills' tones. */
export const GROUP_TONE: Record<string, PillTone> = { done: "green", in_progress: "blue", open: "yellow", ideas: "purple", resolved: "cyan", closed: "grey" };

/** What a tab shows: one type, or the Overview (#marketing-overview) of them all. */
type Scope = { type: HomeTaskType | null; name: string; base: string };

/**
 * The Marketing home (#marketing-agent-home), laid out like the main list: one narrow white panel with Overview and
 * the task types as chips, then the tab's work: what needs attention as cards, and its assets (#marketing-assets)
 * as a grid, each with the work on it underneath.
 */
export function MarketingHome({ slug, data, status = null, view = null }: {
  slug: ProjectRef;
  data: MarketingHomeData;
  /** `?status=`: the grid shows only this group. */
  status?: string | null;
  /** `?view=`: within an aspect, its Tasks (the default) or its assets (#marketing-aspect-tabs). */
  view?: string | null;
}) {
  const home = marketingPath(slug);
  const scope: Scope = data.selected
    ? { type: data.selected, name: data.selected.name, base: `${home}?type=${encodeURIComponent(data.selected.id)}` }
    : { type: null, name: "Marketing", base: home };
  return (
    <section aria-labelledby="marketing-home-title" className={`mx-auto w-full max-w-[920px] ${PANEL}`}>
      {/* No visible title: the Marketing tab above says where you are. */}
      <h1 id="marketing-home-title" className="sr-only">Marketing</h1>
      {data.types.length === 0 ? (
        <div className="mt-4 rounded-2xl bg-zk-bg px-4 py-12 text-center">
          <p className="font-semibold text-zk-text">No marketing task types yet.</p>
          <p className="mt-1.5 text-sm text-zk-muted">An organisation owner or admin can add them in Marketing settings.</p>
        </div>
      ) : (
        <>
          <FolderTabs slug={slug} data={data} />
          {scope.type ? (
            <div className="rounded-b-xl border border-t-0 border-zk-border bg-zk-surface px-4 pb-4">
              <AspectTabs
                scope={scope}
                view={aspectView(view)}
                counts={{ tasks: data.groups.reduce((sum, group) => sum + group.items.length + group.more, 0), assets: data.assets.length }}
                // On the Tasks view; the assets view has the add and filter icons in its list's header.
                actions={aspectView(view) === "tasks" ? <AddAsset slug={slug} typeId={scope.type.id} label={newLabel(scope.type.name)} /> : undefined}
              />
              {aspectView(view) === "tasks" ? (
                <AspectTasks scope={scope} groups={data.groups} assets={data.assets} />
              ) : (
                <WorkFeed slug={slug} scope={{ ...scope, base: `${scope.base}&view=assets` }} groups={data.groups} assets={data.assets} status={status} />
              )}
            </div>
          ) : (
            <div className="rounded-b-xl border border-t-0 border-zk-border bg-zk-surface px-4 pb-4 pt-1">
              <WorkFeed slug={slug} scope={scope} groups={data.groups} assets={data.assets} status={status} />
            </div>
          )}
        </>
      )}
    </section>
  );
}

/** "Pages" → "New Page"; a name that isn't a plural reads "New asset". */
function newLabel(name: string): string {
  return /[^s]s$/i.test(name) ? `New ${name.slice(0, -1)}` : "New asset";
}

/**
 * The marketing aspects as classic folder tabs (#marketing-aspect-tabs): the Feed first, then each aspect (Landing
 * Pages, Content Marketing…), the picked one joined to the panel under it, settings at the end.
 */
function FolderTabs({ slug, data }: { slug: ProjectRef; data: MarketingHomeData }) {
  const total = data.types.reduce((sum, type) => sum + type.count, 0);
  const tab = (selected: boolean) =>
    `relative -mb-px inline-flex min-h-9 items-center gap-1.5 rounded-t-lg border px-3.5 text-[13px] transition ${focus} ${
      selected
        ? "z-10 border-zk-border border-b-zk-surface bg-zk-surface font-semibold text-zk-text"
        : "border-zk-border/70 bg-zk-bg text-zk-text2 hover:bg-zk-chip hover:text-zk-text"
    }`;
  return (
    <nav aria-label="Marketing aspects" className="flex flex-wrap items-end gap-1 border-b border-zk-border">
      {/* First, and where Marketing opens: the Feed, what needs you across every aspect. */}
      <Link href={marketingPath(slug)} scroll={false} aria-current={data.overview ? "page" : undefined} className={tab(data.overview)}>
        Marketing Feed
        <span className="text-[12px] font-normal tabular-nums text-zk-muted">{total}</span>
      </Link>
      {data.types.map((type) => {
        const selected = type.id === data.selected?.id;
        return (
          <Link
            key={type.id}
            href={`${marketingPath(slug)}?type=${encodeURIComponent(type.id)}`}
            scroll={false}
            aria-current={selected ? "page" : undefined}
            className={tab(selected)}
          >
            {type.name}
            <span className="text-[12px] font-normal tabular-nums text-zk-muted">
              {type.count}
              <span className="sr-only">{type.count === 1 ? " task" : " tasks"}</span>
            </span>
          </Link>
        );
      })}
      {/* Marketing settings, at the end of the tabs. */}
      <Link href={marketingPath(slug, "settings")} aria-label="Marketing settings" title="Marketing settings" className={`mb-1 ml-auto inline-flex h-8 w-8 items-center justify-center rounded-lg text-zk-text2 transition hover:bg-zk-chip hover:text-zk-text ${focus}`}>
        <svg {...smallIcon}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></svg>
      </Link>
    </nav>
  );
}

/** An aspect's second toolbar (#marketing-aspect-tabs): Tasks (the default), then its assets. */
type AspectView = "tasks" | "assets";
function aspectView(view: string | null): AspectView {
  return view === "assets" ? view : "tasks";
}

function AspectTabs({ scope, view, counts, actions }: {
  scope: Scope;
  view: AspectView;
  /** How many tasks and assets the aspect has, beside each tab's name. */
  counts: Record<AspectView, number>;
  /** On the right of the toolbar: New Page, on the Tasks view. */
  actions?: ReactNode;
}) {
  const tabs: { key: AspectView; label: string }[] = [
    { key: "tasks", label: "Tasks" },
    { key: "assets", label: scope.name },
  ];
  return (
    // Plain text tabs with their counts, the current one underlined; the actions on the right.
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-zk-border pt-2">
    <nav aria-label={`${scope.name} views`} className="flex flex-wrap gap-x-6">
      {tabs.map((tab) => {
        const current = tab.key === view;
        return (
          <Link
            key={tab.key}
            href={tab.key === "tasks" ? scope.base : `${scope.base}&view=${tab.key}`}
            scroll={false}
            aria-current={current ? "page" : undefined}
            className={`-mb-px inline-flex h-11 items-center gap-1.5 border-b-2 text-[14px] transition ${focus} ${
              current ? "border-zk-text text-zk-text" : "border-transparent text-zk-muted hover:text-zk-text"
            }`}
          >
            {tab.label}
            <span className="tabular-nums">{counts[tab.key]}</span>
          </Link>
        );
      })}
    </nav>
    {actions ? <div className="ml-auto flex shrink-0 items-center gap-2 py-1.5">{actions}</div> : null}
    </div>
  );
}

/** A piece of an aspect's work as a card, like the task list under Your App (#marketing-aspect-tabs). */
function TaskRow({ item, group, assetName }: { item: HomeTaskItem; group: HomeTaskGroup; assetName: string | null }) {
  const tone = PILL_TONES[GROUP_TONE[group.key] ?? "grey"];
  return (
    <li>
      <Link href={item.href} className={`flex items-center gap-4 rounded-2xl border border-zk-border bg-zk-surface px-5 py-4 transition hover:bg-zk-chip ${focus}`}>
        <IssueThumb item={{ title: item.title, files: [] }} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold text-zk-text">{item.title}</span>
          <span className="mt-0.5 block truncate text-[13px] text-zk-muted">
            {assetName ? <span className="mr-1.5 inline-block rounded bg-zk-chip px-1.5 py-px align-[1px] text-[11px] font-medium text-zk-text2">{assetName}</span> : null}
            <span className="tabular-nums">{item.ref}</span>
            {item.agentName ? ` · ${item.agentName}` : ""} · <RowAge date={item.updatedAt} sort="updated" />
          </span>
        </span>
        <span className="shrink-0 rounded-full px-3 py-1 text-[12.5px] font-semibold" style={tone}>{group.heading}</span>
      </Link>
    </li>
  );
}

/** Work as cards, the step that most needs someone first, then the newest. */
function TaskRows({ work, assets, label }: { work: Work[]; assets: HomeAsset[]; label: string }) {
  return (
    <ul aria-label={label} className="m-0 flex list-none flex-col gap-3 p-0">
      {work.map(({ item, group }) => (
        <TaskRow key={item.id} item={item} group={group} assetName={assets.find((asset) => asset.id === item.assetId)?.name ?? null} />
      ))}
    </ul>
  );
}

const byNeed = (a: Work, b: Work) =>
  GROUP_ORDER.indexOf(a.group.key) - GROUP_ORDER.indexOf(b.group.key) || new Date(b.item.updatedAt).getTime() - new Date(a.item.updatedAt).getTime();

/** An aspect's Tasks: every piece of its work as compact rows, like a compressed Work Feed. */
function AspectTasks({ scope, groups, assets }: { scope: Scope; groups: HomeTaskGroup[]; assets: HomeAsset[] }) {
  const work: Work[] = groups.flatMap((group) => group.items.map((item) => ({ item, group }))).sort(byNeed);
  const more = groups.reduce((sum, group) => sum + group.more, 0);
  if (work.length === 0) {
    return <p className="m-0 mt-4 rounded-xl border border-zk-border px-4 py-10 text-center text-sm text-zk-muted">No tasks in {scope.name} yet.</p>;
  }
  // Three segments, as on the Work Feed (#work-feed-sections): In Progress, Todo, then Done; an empty one is hidden.
  const segments = TASK_SEGMENTS.map((segment) => ({ ...segment, work: work.filter(({ group }) => segment.keys.includes(group.key)) })).filter((segment) => segment.work.length > 0);
  return (
    <div className="flex flex-col gap-6 pt-4">
      {segments.map((segment) => (
        <section key={segment.title} aria-labelledby={`tasks-${segment.title}`}>
          <h3 id={`tasks-${segment.title}`} className="m-0 mb-2 px-1 text-[15px] font-semibold text-zk-text">
            {segment.title} <span className="ml-1 text-[13px] font-medium tabular-nums text-zk-muted">{segment.work.length}</span>
          </h3>
          <TaskRows work={segment.work} assets={assets} label={`${scope.name}: ${segment.title}`} />
        </section>
      ))}
      {more > 0 ? <p className="m-0 text-center text-[13px] text-zk-muted">And {more} more not listed.</p> : null}
    </div>
  );
}

/** The Tasks view's segments and the work groups each holds. */
const TASK_SEGMENTS: { title: string; keys: string[] }[] = [
  { title: "In Progress", keys: ["in_progress"] },
  { title: "Todo", keys: ["open", "ideas"] },
  { title: "Done", keys: ["done", "resolved", "closed"] },
];

/**
 * The grid's filter: a funnel button that opens a menu of the tab's statuses, each with its count, and All.
 * Picking one shows only the work in that status (`?status=`); the button turns blue and names it while one is picked.
 */
function StatusFilter({ scope, groups, picked, iconOnly = false }: { scope: Scope; groups: HomeTaskGroup[]; picked: HomeTaskGroup | null; /** Just the funnel, in a list's header. */ iconOnly?: boolean }) {
  const join = scope.base.includes("?") ? "&" : "?";
  const options = [
    { key: null as string | null, label: scope.type ? `All ${scope.name}` : "All work", count: groups.reduce((sum, group) => sum + group.items.length + group.more, 0), href: scope.base },
    ...groups.map((group) => ({ key: group.key as string | null, label: group.heading, count: group.items.length + group.more, href: `${scope.base}${join}status=${encodeURIComponent(group.key)}` })),
  ];
  return (
    // Keyed by the pick, so the menu is closed again once a pick loads.
    <details key={picked?.key ?? "all"} className="group relative">
      <summary
        aria-label={picked ? `Filter: ${picked.heading}` : "Filter"}
        title="Filter"
        className={`${iconOnly ? `inline-flex h-7 w-7 cursor-pointer list-none items-center justify-center rounded-md transition hover:bg-zk-chip [&::-webkit-details-marker]:hidden ${picked ? "text-electric-blue-strong" : "text-zk-text2 hover:text-zk-text"}` : `${TOOL_BUTTON} ${picked ? TOOL_BUTTON_ON : ""}`} ${focus}`}
      >
        <svg {...smallIcon}><path d="M3 5h18l-7 8v6l-4 2v-8L3 5z" /></svg>
        {picked && !iconOnly ? picked.heading : null}
      </summary>
      <div role="menu" aria-label="Filter by status" className="absolute right-0 z-20 mt-1.5 w-56 rounded-xl border border-zk-border bg-zk-surface p-1.5 shadow-none">
        <p className="m-0 px-2.5 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-zk-muted">Status</p>
        {options.map((option) => {
          const current = (picked?.key ?? null) === option.key;
          const tone = option.key ? PILL_TONES[GROUP_TONE[option.key] ?? "grey"] : null;
          return (
            <Link
              key={option.key ?? "all"}
              role="menuitemradio"
              aria-checked={current}
              href={option.href}
              scroll={false}
              className={`flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13px] transition hover:bg-zk-bg ${current ? "font-semibold text-zk-text" : "text-zk-text2"} ${focus}`}
            >
              <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: tone ? tone.color : "transparent", border: tone ? undefined : "1px solid currentColor" }} />
              <span className="min-w-0 flex-1 truncate">{option.label}</span>
              <span className="text-[12px] tabular-nums text-zk-muted">{option.count}</span>
              <svg {...smallIcon} className={`h-3.5 w-3.5 shrink-0 text-zk-accent ${current ? "" : "invisible"}`}><path d="M20 6 9 17l-5-5" /></svg>
            </Link>
          );
        })}
      </div>
    </details>
  );
}

/** The groups that wait on a person: work to review, and ideas to vote on. */
const ATTENTION: Record<string, string> = { done: "Review it", ideas: "Vote on it" };
/** What each of those needs from you, in a sentence, under the asset's name. */
const NEEDS: Record<string, string> = { done: "Work is done on it: review it before it goes live", ideas: "An idea for it is waiting for your vote" };

/** Which work leads an asset's row: the step that most needs someone, then the newest. */
const GROUP_ORDER = HOME_GROUPS.map((group) => group.key as string);

type Work = { item: HomeTaskItem; group: HomeTaskGroup };

/** A row of the grid: an asset with the work on it. */
type Row = { key: string; name: string; asset: HomeAsset; typeName: string | null; work: Work[]; updatedAt: Date };

/**
 * The tab's work (#marketing-agent-home). The Feed (all types): only what needs you, as larger cards, each naming the
 * asset (About Us) and, underneath, what it needs from you (work to review, an idea to vote on). A type's tab: its
 * assets (#marketing-assets) as a grid, each row an asset and, underneath in small text, the work going on with it.
 * All marketing work is on an asset (#marketing-assets), so there is no row of work on none.
 */
function WorkFeed({ slug, scope, groups, assets, status }: { slug: ProjectRef; scope: Scope; groups: HomeTaskGroup[]; assets: HomeAsset[]; status: string | null }) {
  if (!scope.type) return <AttentionFeed slug={slug} groups={groups} assets={assets} />;
  if (groups.length === 0 && assets.length === 0) {
    return (
      <div className="pt-4">
        <div className={`flex min-h-48 flex-col items-center justify-center gap-3 rounded-2xl border border-zk-border bg-zk-surface px-4 py-10 text-center ${LIFT}`}>
          <div>
            <p className="font-semibold text-zk-text">Nothing in {scope.name} yet.</p>
            <p className="mt-1 text-sm text-zk-muted">Add the first one to get started.</p>
          </div>
          <AddAsset slug={slug} typeId={scope.type.id} label={newLabel(scope.type.name)} />
        </div>
      </div>
    );
  }
  // The filter keeps only work in one group; an unknown one keeps it all.
  const picked = groups.find((group) => group.key === status) ?? null;
  const work: Work[] = (picked ? [picked] : groups).flatMap((group) => group.items.map((item) => ({ item, group })));
  const lead = (a: Work, b: Work) =>
    GROUP_ORDER.indexOf(a.group.key) - GROUP_ORDER.indexOf(b.group.key) || new Date(b.item.updatedAt).getTime() - new Date(a.item.updatedAt).getTime();
  const newest = (dates: Date[]) => new Date(Math.max(...dates.map((date) => new Date(date).getTime())));

  const rows: Row[] = assets
    .map((asset) => {
      const on = work.filter((entry) => entry.item.assetId === asset.id).sort(lead);
      return { key: asset.id, name: asset.name, asset, typeName: asset.typeName, work: on, updatedAt: newest([asset.updatedAt, ...on.map((entry) => entry.item.updatedAt)]) };
    })
    // While filtering, an asset with no work in that status drops out.
    .filter((row) => !picked || row.work.length > 0)
    .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  const more = groups.reduce((sum, group) => sum + group.more, 0);

  return (
    <div className={`flex flex-col ${GAP} pt-4`} aria-label={`${scope.name} work`}>
      <section aria-label={`All ${scope.name}`}>
        {/* The filter and New Page are in the list's header. */}
        {/*
          The assets as a list (#marketing-aspect-tabs): a red bar on the left below a score of 40, the asset with its
          address and work, the status of the work on it now, its score as a wide track, and the score on the right.
        */}
        {/* No scroll wrapper: the header's filter and add menus open over the list and mustn't be clipped. */}
        <div className="rounded-xl border border-zk-border bg-zk-surface">
          <div>
            <div className="grid grid-cols-[minmax(0,1.5fr)_64px_120px_minmax(0,1.3fr)_112px] items-center gap-3 border-b border-zk-border bg-zk-bg px-3.5 py-2 text-[12.5px] text-zk-muted">
              <span className="pl-12">{scope.type.name.replace(/s$/, "")}</span>
              <span>Tasks</span>
              <span>Status</span>
              <span>Score</span>
              {/* The list's own tools, at the end of its header: filter by status, add one. */}
              <span className="flex items-center justify-end gap-0.5">
                <StatusFilter scope={scope} groups={groups} picked={picked} iconOnly />
                <AddAsset slug={slug} typeId={scope.type.id} label={newLabel(scope.type.name)} iconOnly />
              </span>
            </div>
            {rows.length === 0 ? (
              <p className="m-0 px-5 py-6 text-center text-[13px] text-zk-muted">Nothing here in that status.</p>
            ) : (
              <ul className="m-0 list-none divide-y divide-zk-divider p-0">
                {rows.map((row) => {
                  const current = row.work[0] ?? null;
                  const score = row.asset.score;
                  const weak = score !== null && score < 40;
                  const colour = score === null ? "" : score < 40 ? "#e5484d" : score < 70 ? "#d99a00" : "#17a673";
                  const host = row.asset.url ? row.asset.url.replace(/^https?:\/\//, "").replace(/\/$/, "") : null;
                  return (
                    <li key={row.key} className="grid grid-cols-[minmax(0,1.5fr)_64px_120px_minmax(0,1.3fr)_112px] relative items-center gap-3 px-3.5 py-2.5 transition hover:bg-zk-bg">
                      {/* A weak page (score below 40) is marked in red on the row's left edge. */}
                      {weak ? <span aria-hidden="true" className="absolute inset-y-2 left-0 w-1 rounded-r-full bg-zk-bad-fg" /> : null}
                      <div className="flex min-w-0 items-center gap-3">
                        <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-zk-border text-zk-text2">
                          <svg {...smallIcon}><path d="M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 9h18M9 21V9" /></svg>
                        </span>
                        <span className="min-w-0">
                          {/* An asset opens its own page, with all the work on it. */}
                          <Link href={marketingPath(slug, `assets/${encodeURIComponent(row.asset.id)}`)} className={`block truncate text-[14.5px] font-medium text-zk-text hover:underline ${focus}`}>
                            {row.name}
                          </Link>
                          {/* A long address is cut at the front, so its end (the page) stays visible. */}
                          <span className="block truncate font-mono text-[12px] text-zk-muted" style={{ direction: "rtl", textAlign: "left" }} title={host ?? undefined}>
                            <bdi>{host ?? "no address"}</bdi>
                          </span>
                        </span>
                      </div>
                      <span className="font-mono text-[13px] tabular-nums text-zk-text2">{row.work.length}</span>
                      <span>
                        {current ? (
                          <span className="inline-flex max-w-full items-center truncate rounded-full border px-2.5 py-0.5 text-[12px] font-semibold" style={PILL_TONES[GROUP_TONE[current.group.key] ?? "grey"]}>
                            {current.group.heading}
                          </span>
                        ) : (
                          <span className="text-[12px] text-zk-muted">No work</span>
                        )}
                      </span>
                      {/* How good it is now (#asset-score), as a wide track; the note is in its tooltip. */}
                      <span className="relative block h-3 min-w-0 overflow-hidden rounded-full bg-zk-chip" title={score === null ? "Not rated yet" : `Score ${score} of 100${row.asset.scoreNote ? `: ${row.asset.scoreNote}` : ""}`}>
                        {score === null ? null : <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${score}%`, backgroundColor: colour, opacity: 0.85 }} />}
                      </span>
                      <span className="text-right">
                        <span className={`block font-mono text-[15px] tabular-nums ${weak ? "text-zk-bad-fg" : "text-zk-text"}`}>{score ?? "—"}</span>
                        <span className="block text-[12px] text-zk-muted"><RowAge date={row.updatedAt} sort="updated" /></span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
        {more > 0 ? <p className="mt-2 text-center text-[13px] text-zk-muted">And {more} more not listed.</p> : null}
      </section>
    </div>
  );
}

/**
 * The Marketing Feed (#marketing-agent-home): what needs you across every type, newest first, as larger cards. Each
 * names the asset the work is on and, underneath, what it needs from you; the pill on the right says it in a word.
 * A card opens its asset's page, where all of that asset's work is.
 */
function AttentionFeed({ slug, groups, assets }: { slug: ProjectRef; groups: HomeTaskGroup[]; assets: HomeAsset[] }) {
  const attention = groups
    .filter((group) => group.key in ATTENTION)
    .flatMap((group) => group.items.map((item) => ({ item, group })))
    .sort((a, b) => new Date(b.item.updatedAt).getTime() - new Date(a.item.updatedAt).getTime());
  return (
    <div className="mt-4 rounded-xl bg-zk-bg p-4" aria-label="Feed">
      {attention.length === 0 ? (
        <div className="flex min-h-40 flex-col items-center justify-center rounded-2xl border border-zk-border bg-zk-surface px-4 py-10 text-center">
          <p className="font-semibold text-zk-text">Nothing needs you right now.</p>
          <p className="mt-1 text-sm text-zk-muted">Work to review and ideas to vote on show up here.</p>
        </div>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {attention.map(({ item, group }) => {
            const tone = PILL_TONES[GROUP_TONE[group.key] ?? "grey"];
            const asset = assets.find((entry) => entry.id === item.assetId);
            const name = asset?.name ?? item.title;
            return (
              <li key={item.id}>
                <Link href={asset ? marketingPath(slug, `assets/${encodeURIComponent(asset.id)}`) : item.href} className={`flex items-center gap-4 rounded-2xl border border-zk-border bg-zk-surface px-5 py-4 transition hover:bg-zk-chip ${focus}`}>
                  <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control text-[15px] font-semibold shadow-none" style={TILE_TONES[toneForName(name)]}>
                    {name.charAt(0).toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold text-zk-text">{name}</span>
                    <span className="mt-0.5 block truncate text-[13px] text-zk-muted">
                      {NEEDS[group.key]} · <RowAge date={item.updatedAt} sort="updated" />
                    </span>
                  </span>
                  <span className="shrink-0 rounded-full px-3 py-1 text-[12.5px] font-semibold" style={tone}>{ATTENTION[group.key]}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

const smallIcon = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true, className: "h-4 w-4" } as const;
