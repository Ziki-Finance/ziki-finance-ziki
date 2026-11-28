import type { ReactNode } from "react";
import Link from "next/link";
import { PILL_TONES, TILE_TONES, toneForName, type PillTone } from "@/lib/pill-tones";
import { marketingPath, type ProjectRef } from "@/lib/project-paths";
import { AddAsset } from "./add-asset";
import { HOME_GROUPS, type HomeAsset, type HomeTaskGroup, type HomeTaskItem, type MarketingHomeData } from "./model";
import { PANEL } from "@/lib/ui-style";
import { TaskSidebar } from "./task-sidebar";
import { ScrollFade } from "./scroll-fade";
import type { MarketingTaskPanel } from "@/app/(app)/[org]/marketing/data";

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-electric-blue";
/** The spreadsheet grid's header cells, body cells and solid pills (an asset's page uses them too). */
export const HEAD = "h-9 border-b border-r border-zk-border px-3 text-left text-[12.5px] font-medium text-zk-text2 last:border-r-0";
export const CELL = "border-b border-r border-zk-divider px-3 py-2 align-middle last:border-r-0";
export const PILL = "inline-flex max-w-full items-center truncate rounded-full px-2.5 py-0.5 text-[12px] font-semibold text-white";

/** Each group's colour, from the pills' tones. */
export const GROUP_TONE: Record<string, PillTone> = { done: "green", in_progress: "blue", open: "yellow", ideas: "purple", resolved: "cyan", closed: "grey" };

/** The task box's height, about eight rows: the rest scrolls inside it, so the library is never pushed off the screen. */
const TASKS_HEIGHT = 360;

/**
 * The Marketing home (#marketing-tasks-library), in two parts that look nothing alike. On top, the tasks: every
 * type's work still going, what needs you first, as separate cards on a grey panel. Below, the library: what exists
 * (pages, posts, videos) as a white table, one tab per type, each row linking to the tasks on it. Tasks come and go;
 * the library only grows.
 */
export function MarketingHome({ slug, data, task = null }: { slug: ProjectRef; data: MarketingHomeData; /** The task picked with `?task=`, shown in the sidebar. */ task?: MarketingTaskPanel | null }) {
  // The page as it is (its library tab), so opening or closing a task keeps the tab.
  const base = data.selected ? `${marketingPath(slug)}?type=${encodeURIComponent(data.selected.id)}` : marketingPath(slug);
  const taskHref = (id: string) => `${base}${base.includes("?") ? "&" : "?"}task=${encodeURIComponent(id)}`;
  return (
    <section aria-labelledby="marketing-home-title" className="mx-auto flex w-full max-w-[920px] flex-col gap-6">
      {/* No visible title: the Marketing tab above says where you are. */}
      <h1 id="marketing-home-title" className="sr-only">Marketing</h1>
      {data.types.length === 0 ? (
        <div className={PANEL}>
          <div className="rounded-2xl bg-zk-bg px-4 py-12 text-center">
            <p className="font-semibold text-zk-text">No marketing task types yet.</p>
            <p className="mt-1.5 text-sm text-zk-muted">An organisation owner or admin can add them in Marketing settings.</p>
          </div>
        </div>
      ) : (
        <>
          <TaskList groups={data.groups} assets={data.assets} taskHref={taskHref} picked={task?.id ?? null} />
          <Library slug={slug} data={data} />
          {task ? (
            <TaskSidebar
              closeHref={base}
              label={task.title}
              details={<TaskDetails slug={slug} task={task} />}
              activity={<TaskActivity task={task} />}
              activityCount={task.activity.length}
            />
          ) : null}
        </>
      )}
    </section>
  );
}

type Work = { item: HomeTaskItem; group: HomeTaskGroup };

/** Which work comes first: the step that most needs someone, then the newest. */
const GROUP_ORDER = HOME_GROUPS.map((group) => group.key as string);
const byNeed = (a: Work, b: Work) =>
  GROUP_ORDER.indexOf(a.group.key) - GROUP_ORDER.indexOf(b.group.key) || new Date(b.item.updatedAt).getTime() - new Date(a.item.updatedAt).getTime();

/** The tasks: every type's work still going, as cards on a grey panel, the first few shown and the rest behind "Show all". */
type CardLinks = { taskHref: (id: string) => string; picked: string | null };

function TaskList({ groups, assets, taskHref, picked }: { groups: HomeTaskGroup[]; assets: HomeAsset[] } & CardLinks) {
  const work: Work[] = groups.flatMap((group) => group.items.map((item) => ({ item, group }))).sort(byNeed);
  const more = groups.reduce((sum, group) => sum + group.more, 0);
  const total = work.length + more;
  const assetName = (item: HomeTaskItem) => assets.find((asset) => asset.id === item.assetId)?.name ?? null;
  return (
    <section aria-labelledby="marketing-tasks-title" className="px-1">
      <h2 id="marketing-tasks-title" className="m-0 mb-3 px-1 text-[13px] font-semibold text-zk-text2">
        Tasks <span className="ml-1 font-medium tabular-nums text-zk-muted">{total}</span>
      </h2>
      {work.length === 0 ? (
        // Nothing going: one quiet line, so the library moves up.
        <p className="m-0 px-1 text-[13px] text-zk-muted">No tasks right now. Ask the marketing agents above to start one.</p>
      ) : (
        <>
          {/* Every task in a box about eight rows high that scrolls on its own, its edges fading while there's more. */}
          <ScrollFade maxHeight={TASKS_HEIGHT} label="Tasks">
            <TaskCards work={work} assetName={assetName} taskHref={taskHref} picked={picked} />
            {more > 0 ? <p className="m-0 px-3 py-2 text-[13px] text-zk-muted">And {more} more not listed.</p> : null}
          </ScrollFade>
        </>
      )}
    </section>
  );
}

/** Each task its own card, apart from the others: its status on top, then what it is, then its type and age. */
/** A task's status as a small circle in its colour: open is empty, in progress half full, review needed ticked, an idea dotted. */
function StatusGlyph({ groupKey }: { groupKey: string }) {
  const colour = PILL_TONES[GROUP_TONE[groupKey] ?? "grey"].color;
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="h-4 w-4 shrink-0" style={{ color: colour }}>
      {groupKey === "ideas" ? (
        <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeDasharray="1.6 2.2" />
      ) : (
        <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.6" />
      )}
      {groupKey === "in_progress" ? <path d="M8 4a4 4 0 0 1 0 8z" fill="currentColor" /> : null}
      {groupKey === "done" ? (
        <>
          <circle cx="8" cy="8" r="4.2" fill="currentColor" />
          <path d="M6.2 8.1l1.3 1.3 2.4-2.6" fill="none" stroke="#fff" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : null}
    </svg>
  );
}

/** "Nov 28". */
function shortDay(date: Date): string {
  return new Date(date).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

const tagChip = "inline-flex h-7 max-w-[150px] shrink-0 items-center gap-1.5 rounded-full border border-zk-border bg-zk-surface px-2.5 text-[12.5px] text-zk-text2";

function TaskCards({ work, assetName, taskHref, picked }: { work: Work[]; assetName: (item: HomeTaskItem) => string | null } & CardLinks) {
  if (work.length === 0) return null;
  return (
    // One row per task, like the issue list: number, status circle and title, then its type and page as chips,
    // the agent on it, and the date on the right.
    <ul className="m-0 flex list-none flex-col p-0">
      {work.map(({ item, group }) => {
        const page = assetName(item);
        const typeName = item.typeName;
        const on = picked === item.id;
        return (
          <li key={item.id} className="min-w-0">
            {/* A row opens the task in the sidebar (#marketing-task-sidebar); the sidebar links to its full page. */}
            <Link
              href={taskHref(item.id)}
              scroll={false}
              aria-current={on ? "true" : undefined}
              className={`flex items-center gap-3 rounded-lg px-3 py-2 text-[14px] transition ${on ? "bg-zk-border" : "hover:bg-zk-border/60"} ${focus}`}
            >
              <span className="w-12 shrink-0 font-mono text-[13px] tabular-nums text-zk-muted">{item.ref}</span>
              <StatusGlyph groupKey={group.key} />
              <span className="sr-only">{group.heading}: </span>
              <span className="min-w-0 flex-1 truncate font-medium text-zk-text">{item.title}</span>
              {typeName ? (
                <span className={`${tagChip} hidden md:inline-flex`}>
                  <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundImage: TILE_TONES[toneForName(typeName)].backgroundImage }} />
                  <span className="truncate">{typeName}</span>
                </span>
              ) : null}
              {page ? (
                <span className={`${tagChip} hidden sm:inline-flex`}>
                  <svg {...smallIcon} className="h-3.5 w-3.5 shrink-0 text-zk-muted"><path d="M21 8 12 3 3 8v8l9 5 9-5zM3 8l9 5 9-5M12 13v8" /></svg>
                  <span className="truncate">{page}</span>
                </span>
              ) : null}
              {item.agentName ? (
                <span title={item.agentName} className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold" style={TILE_TONES[toneForName(item.agentName)]}>
                  {item.agentName.charAt(0).toUpperCase()}
                  <span className="sr-only">, {item.agentName}</span>
                </span>
              ) : (
                <span title="Nobody yet" className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-dashed border-zk-muted text-zk-muted">
                  <svg {...smallIcon} className="h-3.5 w-3.5"><circle cx="12" cy="9" r="3.5" /><path d="M5.5 19a6.5 6.5 0 0 1 13 0" /></svg>
                  <span className="sr-only">, nobody yet</span>
                </span>
              )}
              <span className="w-14 shrink-0 text-right text-[13px] text-zk-muted">{shortDay(item.updatedAt)}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** What a library row says about the work leading on it. */
const CHIP_LABEL: Record<string, string> = { done: "to review", in_progress: "in progress", open: "open", ideas: "idea" };

/**
 * The library (#marketing-tasks-library): what exists, apart from the work on it. A segmented control picks All or one
 * type; under it a clean table, each row an asset: its type, when it last changed, its name with its address, the
 * work on it, and its score on the right.
 */
function Library({ slug, data }: { slug: ProjectRef; data: MarketingHomeData }) {
  const home = marketingPath(slug);
  const total = data.types.reduce((sum, type) => sum + type.assetCount, 0);
  const tabs = [
    { key: null as string | null, label: "All", count: total, href: home },
    ...data.types.map((type) => ({ key: type.id as string | null, label: type.name, count: type.assetCount, href: `${home}?type=${encodeURIComponent(type.id)}` })),
  ];
  const current = data.selected?.id ?? null;
  const work: Work[] = data.groups.flatMap((group) => group.items.map((item) => ({ item, group })));
  const showType = !data.selected;
  // The data holds every type's assets (the task list names them); a type's tab shows only its own.
  const assets = data.selected ? data.assets.filter((asset) => asset.typeId === data.selected?.id) : data.assets;
  const columns = showType ? "grid-cols-[140px_130px_minmax(0,1fr)_120px_56px]" : "grid-cols-[130px_minmax(0,1fr)_120px_56px]";
  return (
    <section aria-labelledby="marketing-library-title" className="flex flex-col gap-3">
      <h2 id="marketing-library-title" className="sr-only">Library</h2>
      <div className="flex flex-wrap items-center gap-2">
        <nav aria-label="Library types" className="flex flex-wrap gap-0.5 rounded-xl bg-zk-border p-1">
          {tabs.map((tab) => {
            const on = tab.key === current;
            return (
              <Link
                key={tab.key ?? "all"}
                href={tab.href}
                scroll={false}
                aria-current={on ? "page" : undefined}
                className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13.5px] transition ${focus} ${on ? "bg-zk-surface font-medium text-zk-text" : "text-zk-text2 hover:text-zk-text"}`}
              >
                {tab.label}
                <span className="tabular-nums text-zk-muted">{tab.count}</span>
              </Link>
            );
          })}
        </nav>
        <span className="ml-auto flex items-center gap-1">
          {data.selected ? <AddAsset slug={slug} typeId={data.selected.id} label={newLabel(data.selected.name)} /> : null}
          <Link href={marketingPath(slug, "settings")} aria-label="Marketing settings" title="Marketing settings" className={`inline-flex h-9 w-9 items-center justify-center rounded-lg border border-zk-border bg-zk-surface text-zk-text2 transition hover:text-zk-text ${focus}`}>
            <svg {...smallIcon}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></svg>
          </Link>
        </span>
      </div>
      <div className="rounded-panel border border-zk-border bg-zk-surface p-2">
        {assets.length === 0 ? (
          <div className="px-4 py-10 text-center">
            <p className="m-0 font-semibold text-zk-text">Nothing in {data.selected?.name ?? "the library"} yet.</p>
            <p className="m-0 mt-1 text-sm text-zk-muted">Finished work lands here: pages, posts, videos.</p>
          </div>
        ) : (
          <>
            <div className={`grid ${columns} items-center gap-4 rounded-lg bg-zk-bg px-4 py-2.5 text-[13px] text-zk-muted`}>
              {showType ? <span>Type</span> : null}
              <span>Updated</span>
              <span>Name</span>
              <span>Tasks</span>
              <span className="text-right">Score</span>
            </div>
            <ul className="m-0 list-none p-0">
              {assets.map((asset) => (
                <AssetRow key={asset.id} slug={slug} asset={asset} columns={columns} showType={showType} work={work.filter((entry) => entry.item.assetId === asset.id).sort(byNeed)} />
              ))}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}

/** "Tue 24 Nov 2026". */
function day(date: Date): string {
  return new Date(date).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

function AssetRow({ slug, asset, columns, showType, work }: { slug: ProjectRef; asset: HomeAsset; columns: string; showType: boolean; work: Work[] }) {
  const host = asset.url ? asset.url.replace(/^https?:\/\//, "").replace(/\/$/, "") : null;
  const lead = work[0] ?? null;
  const leadCount = lead ? work.filter((entry) => entry.group.key === lead.group.key).length : 0;
  const rest = work.length - leadCount;
  const weak = asset.score !== null && asset.score < 40;
  const updated = new Date(Math.max(new Date(asset.updatedAt).getTime(), ...work.map((entry) => new Date(entry.item.updatedAt).getTime())));
  return (
    <li className={`grid ${columns} items-center gap-4 border-b border-zk-divider px-4 py-3.5 last:border-b-0`}>
      {showType ? (
        <span className="min-w-0">
          <span className="inline-block max-w-full truncate rounded-md bg-zk-bg px-2 py-0.5 text-[12.5px] font-medium text-zk-text">{asset.typeName}</span>
        </span>
      ) : null}
      <span className="truncate text-[13.5px] text-zk-muted">{day(updated)}</span>
      <span className="min-w-0 truncate text-[14px]">
        {/* An asset opens its own page, with all the work on it. */}
        <Link href={marketingPath(slug, `assets/${encodeURIComponent(asset.id)}`)} className={`font-medium text-zk-text hover:underline ${focus}`}>
          {asset.name}
        </Link>
        <span className="ml-2 text-zk-muted">{host ?? "No address"}</span>
      </span>
      <span className="flex min-w-0 items-center gap-1.5 text-[13px]">
        {lead ? (
          <>
            <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: PILL_TONES[GROUP_TONE[lead.group.key] ?? "grey"].color }} />
            <span className="truncate text-zk-text2">{leadCount} {CHIP_LABEL[lead.group.key] ?? lead.group.heading.toLowerCase()}</span>
            {rest > 0 ? <span className="tabular-nums text-zk-muted">+{rest}</span> : null}
          </>
        ) : (
          <span className="text-zk-muted">—</span>
        )}
      </span>
      {/* How good it is now (#asset-score), as a number: a fact about the asset, not the progress of a task. */}
      <span className={`text-right text-[14px] tabular-nums ${weak ? "text-zk-bad-fg" : "text-zk-text"}`} title={asset.score === null ? "Not rated yet" : `Score ${asset.score} of 100${asset.scoreNote ? `: ${asset.scoreNote}` : ""}`}>
        {asset.score ?? "—"}
      </span>
    </li>
  );
}

/** "Tue 24 Nov, 09:02". */
function when(date: Date): string {
  return new Date(date).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

/** One section of the sidebar: an icon and heading, an action on the right, then its rows. */
function PanelSection({ icon, title, action, children }: { icon: ReactNode; title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="border-b border-zk-border px-6 py-5">
      <div className="mb-3 flex items-center gap-2.5">
        <span className="text-zk-text2">{icon}</span>
        <h3 className="m-0 mr-auto text-[14.5px] font-semibold text-zk-text">{title}</h3>
        {action}
      </div>
      <dl className="m-0 flex flex-col gap-2.5">{children}</dl>
    </section>
  );
}

function PanelRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 text-[13.5px]">
      <dt className="shrink-0 text-zk-muted">{label}</dt>
      <dd className="m-0 min-w-0 truncate text-right text-zk-text">{children}</dd>
    </div>
  );
}

const actionLink = `text-[13px] text-zk-muted transition hover:text-zk-text ${focus}`;

/** The sidebar's Details: the task, who is on it, what was delivered, and what it asks for. */
function TaskDetails({ slug, task }: { slug: ProjectRef; task: MarketingTaskPanel }) {
  const typeName = task.typeName ?? "Task";
  const tone = PILL_TONES[GROUP_TONE[task.groupKey] ?? "grey"];
  const link = task.delivery?.links[0] ?? null;
  return (
    <>
      <PanelSection icon={<svg {...smallIcon}><path d="M9 4h6a1 1 0 0 1 1 1v1H8V5a1 1 0 0 1 1-1zM8 6H6a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V7a1 1 0 0 0-1-1h-2M9 12h6M9 16h4" /></svg>} title="Task" action={<Link href={task.href} className={actionLink}>Open</Link>}>
        <div className="mb-1 flex items-center gap-3">
          <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[14px] font-semibold" style={TILE_TONES[toneForName(typeName)]}>
            {typeName.charAt(0).toUpperCase()}
          </span>
          <span className="min-w-0">
            <span className="block text-[15px] font-medium leading-snug text-zk-text">{task.title}</span>
            <span className="block text-[12.5px] text-zk-muted">{typeName} · <span className="tabular-nums">{task.ref}</span></span>
          </span>
        </div>
        <PanelRow label="Status">
          <span className="inline-flex items-center gap-2"><span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ backgroundColor: tone.color }} />{task.step}</span>
        </PanelRow>
        <PanelRow label="Page">
          {task.asset ? <Link href={marketingPath(slug, `assets/${encodeURIComponent(task.asset.id)}`)} className={`hover:underline ${focus}`}>{task.asset.name}</Link> : <span className="text-zk-muted">None</span>}
        </PanelRow>
        <PanelRow label="Project">{task.projectName}</PanelRow>
        {task.reward !== null ? <PanelRow label="Reward">{task.reward}</PanelRow> : null}
      </PanelSection>
      <PanelSection icon={<svg {...smallIcon}><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg>} title="Agent">
        <PanelRow label="Working on it">{task.agent ? task.agent.name : <span className="text-zk-muted">Nobody yet</span>}</PanelRow>
        {task.agent ? <PanelRow label="Since">{when(task.agent.since)}</PanelRow> : null}
        <PanelRow label="Filed by">{task.filedBy}</PanelRow>
        <PanelRow label="Filed">{when(task.createdAt)}</PanelRow>
      </PanelSection>
      {task.kind === "issue" ? (
        <PanelSection
          icon={<svg {...smallIcon}><path d="M21 8 12 3 3 8v8l9 5 9-5zM3 8l9 5 9-5M12 13v8" /></svg>}
          title="Delivery"
          action={task.groupKey === "done" ? <Link href={task.href} className={actionLink}>Review</Link> : undefined}
        >
          {task.delivery ? (
            <>
              <PanelRow label="Delivered">{when(task.delivery.at)} · {task.delivery.agentName}</PanelRow>
              <PanelRow label="Deliveries">{task.deliveries}</PanelRow>
              {link ? (
                <PanelRow label="Link">
                  <a href={link} target="_blank" rel="noreferrer" className={`hover:underline ${focus}`}>{link.replace(/^https?:\/\//, "")}</a>
                  {task.delivery.links.length > 1 ? <span className="text-zk-muted"> +{task.delivery.links.length - 1}</span> : null}
                </PanelRow>
              ) : task.delivery.hasText ? <PanelRow label="Work">Attached as a file</PanelRow> : null}
              <p className="m-0 text-[13.5px] leading-relaxed text-zk-text2">{task.delivery.summary}</p>
            </>
          ) : (
            <PanelRow label="Delivered"><span className="text-zk-muted">Nothing yet</span></PanelRow>
          )}
        </PanelSection>
      ) : null}
      <PanelSection icon={<svg {...smallIcon}><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h6" /></svg>} title="Description" action={<Link href={task.href} className={actionLink}>Read all</Link>}>
        <p className="m-0 line-clamp-6 whitespace-pre-line text-[13.5px] leading-relaxed text-zk-text2">{task.summary ?? task.description}</p>
      </PanelSection>
    </>
  );
}

/** The sidebar's Activity: what happened on the task, newest first. */
function TaskActivity({ task }: { task: MarketingTaskPanel }) {
  if (task.activity.length === 0) {
    return <p className="m-0 px-6 py-8 text-center text-[13.5px] text-zk-muted">{task.kind === "idea" ? "Nothing yet: it is an idea waiting for votes." : "Nothing has happened on it yet."}</p>;
  }
  return (
    <ol className="m-0 list-none divide-y divide-zk-divider p-0">
      {task.activity.map((entry) => (
        <li key={entry.id} className="px-6 py-3.5">
          <p className="m-0 text-[13.5px] text-zk-text">{entry.summary}</p>
          <p className="m-0 mt-0.5 text-[12.5px] text-zk-muted">{entry.actor} · {when(entry.at)}</p>
        </li>
      ))}
    </ol>
  );
}

/** "Pages" → "New Page"; a name that isn't a plural reads "New asset". */
function newLabel(name: string): string {
  return /[^s]s$/i.test(name) ? `New ${name.slice(0, -1)}` : "New asset";
}

const smallIcon = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true, className: "h-4 w-4" } as const;
