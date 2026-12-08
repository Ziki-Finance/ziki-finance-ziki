"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { marketingPath, type ProjectRef } from "@/lib/project-paths";
import { AddAsset } from "./add-asset";
import { averageCompletion, type MarketingAssetRow, type MarketingAssets } from "./model";

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-electric-blue";

/** "Pages" → "New Page"; a name that isn't a plural reads "New asset". */
function newLabel(name: string): string {
  return /[^s]s$/i.test(name) ? `New ${name.slice(0, -1)}` : "New asset";
}

/** "24 Nov 2026". */
function day(date: Date): string {
  return new Date(date).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/**
 * The inbox icon in the Marketing task list's top row (#marketing-assets): it opens the assets in place of the tasks
 * (`?assets=1`), and closes them again.
 */
export function AssetsButton({ href, on, count }: { href: string; on: boolean; count: number }) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={on ? "page" : undefined}
      aria-label={on ? "Back to the tasks" : `Assets, ${count}`}
      title={on ? "Back to the tasks" : "Assets"}
      className={`relative inline-flex h-8 w-8 items-center justify-center rounded-lg border bg-zk-surface transition ${focus} ${
        on ? "border-electric-blue-strong text-electric-blue-strong" : "border-zk-border text-zk-text2 hover:bg-zk-chip hover:text-zk-text"
      }`}
    >
      {/* An inbox tray. */}
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M22 12h-6l-2 3h-4l-2-3H2" />
        <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
      </svg>
    </Link>
  );
}


/** The meter's colour stops, left to right: orange, lime, green, deep green. Each bar takes the colour at its place. */
const BAR_STOPS: readonly [number, number, number][] = [
  [0xf5, 0xa0, 0x6a],
  [0xa8, 0xcf, 0x45],
  [0x5c, 0xb8, 0x5c],
  [0x2f, 0x9e, 0x57],
];
const BAR_WIDTH = 5;
const BAR_GAP = 3;

/** The colour at `at` (0 at the left end, 1 at the right) along BAR_STOPS. */
function barTone(at: number): string {
  const scaled = Math.min(Math.max(at, 0), 1) * (BAR_STOPS.length - 1);
  const index = Math.min(Math.floor(scaled), BAR_STOPS.length - 2);
  const mix = scaled - index;
  const [from, to] = [BAR_STOPS[index], BAR_STOPS[index + 1]];
  return `rgb(${from.map((value, channel) => Math.round(value + (to[channel] - value) * mix)).join(",")})`;
}

/**
 * A score as a row of upright bars across the cell, then its percentage: the bars light up to the score, each in the
 * colour at its place (orange at the left, through lime, to deep green at the right), so a better score reaches further
 * into the green; the rest stay grey. Unrated: all grey and 0%.
 */
export function ScoreMeter({ score, title }: { score: number | null; /** Its hover text; the average by default. */ title?: string }) {
  // As many bars as fit across the cell, counted again when it changes width.
  const barsRef = useRef<HTMLSpanElement>(null);
  const [count, setCount] = useState(12);
  useEffect(() => {
    const element = barsRef.current;
    if (!element) return;
    const measure = () => setCount(Math.max(4, Math.floor((element.clientWidth + BAR_GAP) / (BAR_WIDTH + BAR_GAP))));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const filled = score === null ? 0 : Math.max(score > 0 ? 1 : 0, Math.round((score / 100) * count));
  return (
    <span className="flex w-full items-center gap-2" title={title ?? (score === null ? "Nothing here yet" : `On average ${score}% complete`)}>
      <span ref={barsRef} aria-hidden="true" className="flex min-w-0 flex-1 items-center justify-between overflow-hidden">
        {Array.from({ length: count }, (_, bar) => (
          <span
            key={bar}
            className="h-[11px] shrink-0 rounded-full"
            style={{ width: BAR_WIDTH, backgroundColor: bar < filled ? barTone(count > 1 ? bar / (count - 1) : 0) : "var(--zk-border, #e2e2e2)" }}
          />
        ))}
      </span>
      <span className="text-[11px] tabular-nums text-zk-text2">{`${score ?? 0}%`}</span>
    </span>
  );
}

/** Each asset type's soft, washed-out colour (salmon, sky, lavender, mint, peach, pink, aqua, grey), by its place in the list, so no two types share one: a stripe down its rows' left edge and its tab's. */
const TYPE_TONES = ["#f9b4a5", "#b3d2fa", "#c7bbf6", "#a8e2c6", "#fcd5a0", "#f5b9d0", "#a6dfda", "#cfd4de"] as const;

/** A coloured stripe down an element's left edge. */
const stripe = (color: string | null) => (color ? { boxShadow: `inset 4px 0 0 ${color}` } : undefined);

/** A thin white line down a column name's left, through the header band's full height, halfway into the gap. */
const SPLIT = "relative before:absolute before:-left-2 before:-top-1 before:-bottom-1 before:w-px before:bg-zk-surface before:content-['']";

const COLUMNS = "grid-cols-[minmax(0,1.4fr)_110px_minmax(0,1fr)_minmax(120px,1fr)_44px_96px]";

/**
 * Every asset (#marketing-assets), shown in place of the tasks, as one table: a strip across the top, All and then each
 * type with how many assets it has and a meter of how complete they are on average, which also picks one; then a row
 * per asset: its name, type, address, how complete it is, its score and when it last changed. A folder (#asset-folders)
 * is one row, with how many it holds; its sub-assets are listed on its page. A row opens the asset's page.
 */
export function AssetsGrid({ slug, data }: { slug: ProjectRef; data: MarketingAssets }) {
  // The type picked in the strip; null is All.
  const [typeId, setTypeId] = useState<string | null>(null);
  const picked = data.types.find((type) => type.id === typeId) ?? null;
  const typeName = (id: string) => data.types.find((type) => type.id === id)?.name ?? "";
  const typeTone = (id: string | null): string | null => {
    const index = data.types.findIndex((type) => type.id === id);
    return index < 0 ? null : TYPE_TONES[index % TYPE_TONES.length];
  };
  const inView = picked ? data.assets.filter((asset) => asset.typeId === picked.id) : data.assets;
  const byName = (a: MarketingAssetRow, b: MarketingAssetRow) => typeName(a.typeId).localeCompare(typeName(b.typeId)) || a.name.localeCompare(b.name);
  const ids = new Set(inView.map((asset) => asset.id));
  const childrenOf = (folderId: string) => inView.filter((asset) => asset.parentId === folderId);
  // Top level: every asset not inside a folder that is shown. A folder's sub-assets are on the folder's page.
  const top = inView.filter((asset) => !asset.parentId || !ids.has(asset.parentId)).sort(byName);

  if (data.types.length === 0) {
    return (
      <div className="rounded-2xl border border-zk-border bg-zk-surface px-5 py-10 text-center">
        <p className="m-0 font-semibold text-zk-text">No marketing task types yet.</p>
        <p className="m-0 mt-1 text-sm text-zk-muted">An organisation owner or admin can add them in Marketing settings.</p>
      </div>
    );
  }
  return (
    <section aria-label="Assets">
      {/* All, then the types: each a cell with how many assets it has and, under it, how complete they are. */}
      <div className="pb-3">
        <div role="toolbar" aria-label="Asset types" className="grid grid-flow-col auto-cols-fr overflow-x-auto rounded-xl border border-zk-border">
          {[{ id: null as string | null, name: "All", assets: data.assets }, ...data.types.map((type) => ({ id: type.id as string | null, name: type.name, assets: data.assets.filter((asset) => asset.typeId === type.id) }))].map((cell) => {
            const on = (picked?.id ?? null) === cell.id;
            return (
              <button
                key={cell.id ?? "all"}
                type="button"
                aria-pressed={on}
                onClick={() => setTypeId(cell.id)}
                style={stripe(typeTone(cell.id))}
                className={`min-w-[120px] border-r border-zk-border px-3.5 py-2.5 text-left transition last:border-r-0 ${focus} ${on ? "bg-zk-bg" : "hover:bg-zk-bg/60"}`}
              >
                <span className="flex items-baseline justify-between gap-2 whitespace-nowrap">
                  <span className={`min-w-0 truncate text-[13.5px] text-zk-text ${on ? "font-semibold" : "font-medium"}`}>{cell.name}</span>
                  <span className="shrink-0 text-[12.5px] tabular-nums text-zk-muted">{cell.assets.filter((asset) => !asset.isFolder).length}</span>
                </span>
                {/* How complete they are, on average (#asset-completion). */}
                <span className="mt-1.5 flex w-full whitespace-nowrap">
                  <ScoreMeter score={averageCompletion(cell.assets)} />
                </span>
              </button>
            );
          })}
        </div>
      </div>
      {/* The table. */}
      <div role="table" aria-label={picked ? `${picked.name} assets` : "Every asset"} className="min-w-0 overflow-x-auto border border-zk-border bg-zk-surface shadow-[0_1px_2px_rgba(16,24,40,0.05),0_4px_12px_rgba(16,24,40,0.06)]">
        {/* The column names in a thin grey band, as the other tables' headers. */}
        <div role="row" className={`grid ${COLUMNS} items-center gap-4 border-b border-zk-border bg-zk-text/[0.07] px-3 py-1 text-[10.5px] text-zk-text2`}>
          <span role="columnheader">Asset</span>
          <span role="columnheader" className={SPLIT}>Type</span>
          <span role="columnheader" className={SPLIT}>Address</span>
          <span role="columnheader" className={SPLIT}>Progress</span>
          <span role="columnheader" className={`${SPLIT} text-right`}>Score</span>
          <span role="columnheader" className={`${SPLIT} flex items-center justify-end gap-2`}>
            Updated
            {picked ? <AddAsset slug={slug} typeId={picked.id} label={newLabel(picked.name)} iconOnly /> : null}
          </span>
        </div>
        {top.length === 0 ? (
          <p className="m-0 px-3 py-8 text-center text-[13px] text-zk-muted">Nothing in {picked?.name ?? "the library"} yet. Ask for a page, a post or a video in the box above.</p>
        ) : (
          top.map((asset) =>
            asset.isFolder ? (
              <FolderRow key={asset.id} slug={slug} folder={asset} items={childrenOf(asset.id)} typeName={typeName(asset.typeId)} color={typeTone(asset.typeId)} />
            ) : (
              <AssetRow key={asset.id} slug={slug} asset={asset} typeName={typeName(asset.typeId)} color={typeTone(asset.typeId)} />
            ),
          )
        )}
      </div>
    </section>
  );
}

const rowClass = `grid ${COLUMNS} items-center gap-4 border-b border-zk-divider px-3 py-1.5 text-[11.5px] transition last:border-b-0 hover:bg-zk-bg`;

/** An asset's progress and score cells: how complete it is (#asset-completion) and how good (#asset-score). */
function MeasureCells({ completion, completionNote, score, scoreNote }: { completion: number | null; completionNote?: string | null; score: number | null; scoreNote: string | null }) {
  return (
    <>
      <span role="cell" className="flex min-w-0">
        <ScoreMeter score={completion} title={completion === null ? "Not judged yet" : `${completion}% complete${completionNote ? `: ${completionNote}` : ""}`} />
      </span>
      <span role="cell" className="text-right text-[11.5px] tabular-nums text-zk-text2" title={score === null ? "Not rated yet" : `Score ${score} of 100${scoreNote ? `: ${scoreNote}` : ""}`}>
        {score ?? "—"}
      </span>
    </>
  );
}

/** One asset as a table row, its type's colour down the left edge. */
function AssetRow({ slug, asset, typeName, color }: { slug: ProjectRef; asset: MarketingAssetRow; typeName: string; color: string | null }) {
  const host = asset.url ? asset.url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "") : null;
  return (
    <Link role="row" href={marketingPath(slug, `assets/${encodeURIComponent(asset.id)}`)} style={stripe(color)} className={`${rowClass} ${focus}`}>
      <span role="cell" className="truncate text-zk-text">{asset.name}</span>
      <span role="cell" className="truncate text-zk-muted">{typeName}</span>
      <span role="cell" className="truncate text-zk-muted">{host ?? "No address"}</span>
      <MeasureCells completion={asset.completion} completionNote={asset.completionNote} score={asset.score} scoreNote={asset.scoreNote} />
      <span role="cell" className="text-right tabular-nums text-zk-text2">{day(asset.updatedAt)}</span>
    </Link>
  );
}

/**
 * A folder of assets (#asset-folders) as one row, like an asset's: a folder icon, its name, how many it holds and how
 * complete they are on average. It opens the folder's page, which lists them.
 */
function FolderRow({ slug, folder, items, typeName, color }: { slug: ProjectRef; folder: MarketingAssetRow; items: MarketingAssetRow[]; typeName: string; color: string | null }) {
  return (
    <Link role="row" href={marketingPath(slug, `assets/${encodeURIComponent(folder.id)}`)} style={stripe(color)} className={`${rowClass} ${focus}`}>
      <span role="cell" className="flex min-w-0 items-center gap-1.5">
        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 shrink-0 text-zk-muted" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z" /></svg>
        <span className="min-w-0 truncate text-zk-text">{folder.name}</span>
        <span className="shrink-0 tabular-nums text-zk-muted">{items.length}</span>
      </span>
      <span role="cell" className="truncate text-zk-muted">{typeName}</span>
      <span role="cell" className="truncate text-zk-muted">Folder</span>
      <MeasureCells completion={averageCompletion(items)} score={folder.score} scoreNote={folder.scoreNote} />
      <span role="cell" className="text-right tabular-nums text-zk-text2">{day(folder.updatedAt)}</span>
    </Link>
  );
}
