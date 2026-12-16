import Link from "next/link";
import { RowAge } from "@/components/issue-row-meta";
import { PILL_TONES } from "@/lib/pill-tones";
import { marketingAssetPath, marketingPath, type ProjectRef } from "@/lib/project-paths";
import type { MarketingAssetPage, MarketingSubAsset } from "@/app/(app)/[org]/marketing/data";
import { isVideoType } from "@/lib/marketing/video";
import { VideoStudio } from "@/components/marketing/video/video-studio";
import { AssetAsTask } from "./asset-as-task";
import { AssetChat } from "./asset-chat";
import { ScoreMeter } from "./assets-menu";
import type { MarketingQuota } from "./marketing-chat";
import { AssetScore } from "./asset-score";
import { AssetUrl } from "./asset-url";
import { GROUP_TONE, PILL } from "./grid";
import { PANEL, SECTION_TITLE } from "@/lib/ui-style";

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-electric-blue";

/**
 * One marketing asset's page (#marketing-assets): where it sits (Marketing › Pages › Car Pages › Honda Civic Page),
 * its address, how complete it is (#asset-completion) and how good, the box that asks Ziki for work on it
 * (#marketing-request-split), a folder's sub-assets (#asset-folders), and every piece of work on it as a grid, newest
 * first, each opening its ticket. A video's page also holds the video studio.
 */
export function AssetPage({ slug, data, quota }: { slug: ProjectRef; data: MarketingAssetPage; quota: MarketingQuota }) {
  const { asset, children, items } = data;
  const assetHref = (assetSlug: string) => marketingAssetPath(slug, assetSlug);
  const typeHref = `${marketingPath(slug)}?type=${encodeURIComponent(asset.typeId)}`;
  return (
    <section aria-labelledby="asset-title" className={`mx-auto w-full max-w-[920px] ${PANEL}`}>
      <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-[13px] text-zk-muted">
        <Link href={marketingPath(slug)} className={`hover:text-zk-text hover:underline ${focus}`}>Marketing</Link>
        <span aria-hidden="true">›</span>
        <Link href={typeHref} className={`hover:text-zk-text hover:underline ${focus}`}>{asset.typeName}</Link>
        {asset.parent ? (
          <>
            <span aria-hidden="true">›</span>
            <Link href={assetHref(asset.parent.slug)} className={`hover:text-zk-text hover:underline ${focus}`}>{asset.parent.name}</Link>
          </>
        ) : null}
      </nav>
      {/* The name on the left; its address, with an edit pencil, on the right. */}
      <header className="mt-1.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h1 id="asset-title" className={`min-w-0 ${SECTION_TITLE}`}>{asset.name}</h1>
        <AssetUrl slug={slug} assetId={asset.id} url={asset.url} />
      </header>
      {/* For an asset that is really a task (#asset-as-task). Not for a folder that holds sub-assets. */}
      {asset.isFolder && children.length ? null : (
        <div className="mt-2 flex justify-end">
          <AssetAsTask slug={slug} assetId={asset.id} assetName={asset.name} disabled={quota.low} />
        </div>
      )}
      {/* How complete it is, as Ziki's LLM judged it (a folder: its sub-assets' average), then how good it is. */}
      <div className="mt-3 flex items-center gap-3">
        <span className="w-[92px] shrink-0 text-[12.5px] font-semibold text-zk-text2">Progress</span>
        <span className="flex max-w-[220px] flex-1">
          <ScoreMeter score={asset.completion} title={asset.completion === null ? "Not judged yet" : `${asset.completion}% complete`} />
        </span>
        <span className="min-w-0 flex-1 truncate text-[12.5px] text-zk-muted">
          {asset.completionNote ?? (asset.completion === null ? "Not judged yet" : "")}
        </span>
      </div>
      <div className="mt-2">
        <AssetScore slug={slug} assetId={asset.id} score={asset.score} note={asset.scoreNote} scoredAt={asset.scoredAt} />
      </div>
      {!asset.isFolder && isVideoType(asset.typeName) ? (
        <div className="mt-4">
          <VideoStudio slug={slug} assetId={asset.id} assetName={asset.name} outputs={data.videoOutputs} latestTask={items[0] ? { title: items[0].title, href: items[0].href, status: items[0].label || items[0].groupHeading, awaiting: ["open", "in_progress"].includes(items[0].groupKey) } : null} />
        </div>
      ) : null}
      {/* Ask Ziki for work: it writes the tasks and files each as a ticket on this asset (or, on a folder, adds to it). */}
      <div className="mt-4">
        <AssetChat slug={slug} assetId={asset.id} assetName={asset.name} isFolder={asset.isFolder} quota={quota} />
      </div>
      {/* The work first, as a to-do list; a folder's sub-assets under it. */}
      <TaskChecklist items={items} assetName={asset.name} />
      {asset.isFolder ? <SubAssets items={children} hrefOf={assetHref} folderName={asset.name} /> : null}
    </section>
  );
}

/** A folder's sub-assets (#asset-folders): each with how complete it is and how much work is open on it, opening its page. */
function SubAssets({ items, hrefOf, folderName }: { items: MarketingSubAsset[]; hrefOf: (assetSlug: string) => string; folderName: string }) {
  return (
    <div className="mt-4 rounded-xl bg-zk-bg p-4">
      <h2 className={`mb-3 flex items-center gap-2 px-1 ${SECTION_TITLE}`}>
        In {folderName}
        <span className="text-[12px] font-normal tabular-nums text-zk-muted">{items.length}</span>
      </h2>
      {items.length === 0 ? (
        <p className="m-0 rounded-lg border border-zk-border bg-zk-surface px-3 py-8 text-center text-[13px] text-zk-muted">Nothing in {folderName} yet. Say what to add in the box above.</p>
      ) : (
        <ul className="m-0 divide-y divide-zk-divider overflow-hidden rounded-lg border border-zk-border bg-zk-surface p-0">
          {items.map((item) => (
            <li key={item.id} className="list-none">
              <Link href={hrefOf(item.slug)} className={`grid grid-cols-[minmax(0,1fr)_minmax(120px,220px)_96px] items-center gap-4 px-3 py-2 text-[13px] transition hover:bg-zk-bg ${focus}`}>
                <span className="min-w-0 truncate font-medium text-zk-text">{item.name}</span>
                <span className="flex min-w-0">
                  <ScoreMeter score={item.completion} title={item.completion === null ? "Not judged yet" : `${item.completion}% complete${item.completionNote ? `: ${item.completionNote}` : ""}`} />
                </span>
                <span className="text-right text-[12px] tabular-nums text-zk-muted">
                  {item.openWork ? `${item.openWork} open` : "Nothing open"}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Finished work: live or closed. Waiting for review is still to do. */
const FINISHED = new Set(["resolved", "closed"]);

/**
 * The work on an asset as a to-do list: each ticket a line with a tick once it is finished (live or closed), its
 * number, title, who has it, when it last moved and its status. What is still to do comes first, newest first; then
 * what is finished. Each line opens its ticket.
 */
function TaskChecklist({ items, assetName }: { items: MarketingAssetPage["items"]; assetName: string }) {
  const ordered = [...items.filter((item) => !FINISHED.has(item.groupKey)), ...items.filter((item) => FINISHED.has(item.groupKey))];
  const finished = items.length - items.filter((item) => !FINISHED.has(item.groupKey)).length;
  return (
    <div className="mt-4 rounded-xl bg-zk-bg p-4">
      <h2 className={`mb-3 flex items-center gap-2 px-1 ${SECTION_TITLE}`}>
        To do on {assetName}
        <span className="text-[12px] font-normal tabular-nums text-zk-muted">{items.length ? `${finished} of ${items.length} done` : ""}</span>
      </h2>
      {ordered.length === 0 ? (
        <p className="m-0 rounded-lg border border-zk-border bg-zk-surface px-3 py-8 text-center text-[13px] text-zk-muted">
          Nothing to do on {assetName} yet. Say what to do in the box above.
        </p>
      ) : (
        <ul className="m-0 divide-y divide-zk-divider overflow-hidden rounded-lg border border-zk-border bg-zk-surface p-0">
          {ordered.map((item) => {
            const done = FINISHED.has(item.groupKey);
            return (
              <li key={item.id} className="list-none">
                <Link href={item.href} className={`flex items-center gap-3 px-3 py-2.5 text-[13.5px] transition hover:bg-zk-bg ${focus}`}>
                  <span
                    role="img"
                    aria-label={done ? "Done" : "To do"}
                    className={`inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[5px] border ${done ? "border-zk-ok-fg bg-zk-ok-fg text-white" : "border-zk-text2/40 bg-zk-surface"}`}
                  >
                    {done ? <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg> : null}
                  </span>
                  <span className="w-12 shrink-0 text-[12px] tabular-nums text-zk-muted">{item.ref}</span>
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate font-medium ${done ? "text-zk-muted line-through" : "text-zk-text"}`}>{item.title}</span>
                    {item.label ? (
                      <span className="mt-0.5 block truncate text-[12px] text-zk-muted">{item.label}</span>
                    ) : null}
                  </span>
                  {item.agentName ? <span className="hidden max-w-[160px] shrink-0 truncate rounded bg-zk-chip px-2 py-0.5 text-[12.5px] text-zk-text sm:inline-block">{item.agentName}</span> : null}
                  <span className="hidden w-[84px] shrink-0 text-right text-[12px] text-zk-text2 sm:block"><RowAge date={item.updatedAt} sort="updated" /></span>
                  <span className="w-[104px] shrink-0 text-right">
                    <span className={PILL} style={{ backgroundColor: PILL_TONES[GROUP_TONE[item.groupKey] ?? "grey"].color }}>{item.groupHeading}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
