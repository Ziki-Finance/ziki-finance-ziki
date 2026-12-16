"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ListBox, ListBoxItem } from "react-aria-components";
import {
  createColumnHelper,
  createSortedRowModel,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_basic,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import { RowAge } from "@/components/issue-row-meta";
import { marketingAssetPath, type ProjectRef } from "@/lib/project-paths";
import { AddAsset } from "./add-asset";
import { VideoGuidelinesForm } from "@/components/marketing/settings/video-guidelines-form";
import { isVideoType } from "@/lib/marketing/video";
import { averageCompletion, averageQuality, outOfTen, type MarketingAssetRow, type MarketingAssets } from "./model";

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-electric-blue";

/** "Pages" → "New Page"; a name that isn't a plural reads "New asset". */
function newLabel(name: string): string {
  return /[^s]s$/i.test(name) ? `New ${name.slice(0, -1)}` : "New asset";
}


/**
 * The inbox icon in the Marketing task list's top row (#marketing-assets): it opens the assets in place of the tasks
 * (`/<org>/marketing/assets`), and closes them again.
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
 * A quality score's colour, from the meter's colours by how good it is: orange up to 55%, into lime around 70%,
 * green from 80% and deep green near 100%.
 */
const QUALITY_STOPS: readonly [number, readonly [number, number, number]][] = [
  [0, BAR_STOPS[0]],
  [55, BAR_STOPS[0]],
  [70, BAR_STOPS[1]],
  [82, BAR_STOPS[2]],
  [100, BAR_STOPS[3]],
];
function qualityTone(score: number): string {
  const value = Math.min(Math.max(score, 0), 100);
  const upper = QUALITY_STOPS.findIndex(([at]) => at >= value);
  if (upper <= 0) return `rgb(${QUALITY_STOPS[0][1].join(",")})`;
  const [fromAt, from] = QUALITY_STOPS[upper - 1];
  const [toAt, to] = QUALITY_STOPS[upper];
  const mix = toAt === fromAt ? 1 : (value - fromAt) / (toAt - fromAt);
  return `rgb(${from.map((channel, index) => Math.round(channel + (to[index] - channel) * mix)).join(",")})`;
}

/**
 * A score as a row of upright bars across the cell, then its percentage: the bars light up to the score, each in the
 * colour at its place (orange at the left, through lime, to deep green at the right), so a better score reaches further
 * into the green; the rest stay grey. Unrated: all grey and 0%.
 */
export function ScoreMeter({ score, title, tenths = false }: {
  score: number | null;
  /** Its hover text; the average by default. */
  title?: string;
  /** Label it out of 10 ("8.2"), as quality is shown, instead of a percentage. */
  tenths?: boolean;
}) {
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
    <span className="flex w-full items-center gap-2" title={title ?? (score === null ? "Nothing here yet" : tenths ? `Average quality ${outOfTen(score)} out of 10` : `On average ${score}% complete`)}>
      <span ref={barsRef} aria-hidden="true" className="flex min-w-0 flex-1 items-center justify-between overflow-hidden">
        {Array.from({ length: count }, (_, bar) => (
          <span
            key={bar}
            className="h-[11px] shrink-0 rounded-full"
            style={{ width: BAR_WIDTH, backgroundColor: bar < filled ? barTone(count > 1 ? bar / (count - 1) : 0) : "var(--zk-border, #e2e2e2)" }}
          />
        ))}
      </span>
      <span className="text-[11px] tabular-nums text-zk-text2">{tenths ? outOfTen(score ?? 0) : `${score ?? 0}%`}</span>
    </span>
  );
}

/** Each asset type's soft, washed-out colour (salmon, sky, lavender, mint, peach, pink, aqua, grey), by its place in the list, so no two types share one: a stripe down its rows' left edge and its tab's. */
const TYPE_TONES = ["#f9b4a5", "#b3d2fa", "#c7bbf6", "#a8e2c6", "#fcd5a0", "#f5b9d0", "#a6dfda", "#cfd4de"] as const;

/** A coloured stripe down an element's left edge. */
const stripe = (color: string | null) => (color ? { boxShadow: `inset 4px 0 0 ${color}` } : undefined);

/** A thin white line down a column name's left, through the header band's full height, halfway into the gap. */
const SPLIT = "relative before:absolute before:-left-2 before:-top-1 before:-bottom-1 before:w-px before:bg-zk-surface before:content-['']";

const COLUMNS = "grid-cols-[minmax(0,2.6fr)_100px_minmax(0,1fr)_56px_84px_80px]";

/** An asset's status, from how complete it is and the work open on it, as a soft pill. */
type AssetStatus = { label: string; fg: string; bg: string; bd: string };
// The reference table's pill colours: green, indigo, amber, orange, grey; soft fill, a faint border of the same hue.
const STATUS = {
  complete: { label: "Complete", fg: "#15803d", bg: "#e8f7ee", bd: "#c6ebd4" },
  inProgress: { label: "In progress", fg: "#4f46e5", bg: "#eef0ff", bd: "#d5d9fb" },
  toDo: { label: "To do", fg: "#b7791f", bg: "#fff7e3", bd: "#f8e4b0" },
  needsWork: { label: "Needs work", fg: "#e8590c", bg: "#fff1e7", bd: "#fdd3b8" },
  notStarted: { label: "Not started", fg: "#6b7280", bg: "#f3f4f6", bd: "#e2e4e8" },
} satisfies Record<string, AssetStatus>;

function assetStatus(completion: number | null, openWork: number): AssetStatus {
  if ((completion ?? 0) >= 100) return STATUS.complete;
  if (openWork > 0) return (completion ?? 0) > 0 ? STATUS.inProgress : STATUS.toDo;
  // Not finished and nothing open on it: someone should ask for work.
  return (completion ?? 0) > 0 ? STATUS.needsWork : STATUS.notStarted;
}

function StatusPill({ status }: { status: AssetStatus }) {
  return (
    <span className="inline-flex max-w-full items-center truncate rounded-md border px-2 py-0.5 text-[11px] font-medium" style={{ color: status.fg, backgroundColor: status.bg, borderColor: status.bd }}>
      {status.label}
    </span>
  );
}

/** A type's small icon, picked from its name: a page, a post, a speech bubble, a megaphone, a magnifier, a film. */
function TypeIcon({ name }: { name: string }) {
  const paths =
    /video|film/i.test(name) ? ["M3 6h13v12H3z", "m16 10 5-3v10l-5-3"]
    : /social/i.test(name) ? ["M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"]
    : /seo|search/i.test(name) ? ["M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z", "m21 21-4.3-4.3"]
    : /outreach|email|newsletter|campaign/i.test(name) ? ["m3 11 18-5v12L3 13z", "M11.6 16.8a3 3 0 1 1-5.8-1.6"]
    : /content|post|blog|article/i.test(name) ? ["M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z", "M14 3v6h6", "M8 13h8M8 17h5"]
    : ["M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z", "M3 9h18"];
  return (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 shrink-0 text-zk-muted" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths.map((d) => <path key={d} d={d} />)}
    </svg>
  );
}

/** A globe, before an asset's address. */
const GLOBE = (
  <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 shrink-0 text-zk-muted" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="10" />
    <path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
  </svg>
);

/** One row of the assets table: an asset, or a folder with the assets it holds (#asset-folders), and what its cells show. */
type GridRow = {
  asset: MarketingAssetRow;
  /** A folder's assets; null for an asset. */
  items: MarketingAssetRow[] | null;
  typeName: string;
  color: string | null;
  host: string | null;
  quality: number | null;
  qualityNote: string | null;
  openWork: number;
  status: AssetStatus;
};

/** Status, worst first, so sorting by it puts what needs attention together. */
const STATUS_RANK = [STATUS.notStarted, STATUS.needsWork, STATUS.toDo, STATUS.inProgress, STATUS.complete];

// TanStack Table (#marketing-assets): sorting only; the sidebar's type is picked before the rows reach the table.
const features = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric, basic: sortFn_basic },
});
const column = createColumnHelper<typeof features, GridRow>();
const columns = column.columns([
  column.accessor((row) => row.asset.name, { id: "asset", header: "Asset", sortFn: "alphanumeric" }),
  column.accessor((row) => row.typeName, { id: "type", header: "Type", sortFn: "alphanumeric" }),
  column.accessor((row) => row.host ?? "", { id: "address", header: "Address", sortFn: "alphanumeric" }),
  column.accessor((row) => row.quality ?? -1, { id: "quality", header: "Quality", sortFn: "basic" }),
  column.accessor((row) => STATUS_RANK.indexOf(row.status), { id: "status", header: "Status", sortFn: "basic" }),
  column.accessor((row) => new Date(row.asset.updatedAt).getTime(), { id: "updated", header: "Updated", sortFn: "basic" }),
]);

/**
 * Every asset (#marketing-assets), shown in place of the tasks: a sidebar of All and then each type with how many
 * assets it has (its average quality on hover), which picks one; beside it a table with a row per asset: its name,
 * type, address, quality, status and when it last changed, sorted by clicking a column's name. A folder
 * (#asset-folders) is one row, with how many it holds; its sub-assets are listed on its page. A row opens the asset's
 * page.
 */
export function AssetsGrid({ slug, data }: { slug: ProjectRef; data: MarketingAssets }) {
  // The type picked in the sidebar; null is All.
  const [typeId, setTypeId] = useState<string | null>(null);
  const picked = data.types.find((type) => type.id === typeId) ?? null;
  const typeName = (id: string) => data.types.find((type) => type.id === id)?.name ?? "";
  const typeTone = (id: string | null): string | null => {
    const index = data.types.findIndex((type) => type.id === id);
    return index < 0 ? null : TYPE_TONES[index % TYPE_TONES.length];
  };
  const inView = picked ? data.assets.filter((asset) => asset.typeId === picked.id) : data.assets;
  const ids = new Set(inView.map((asset) => asset.id));
  // Top level: every asset not inside a folder that is shown, by type then name until a column is sorted.
  const rows: GridRow[] = inView
    .filter((asset) => !asset.parentId || !ids.has(asset.parentId))
    .sort((a, b) => typeName(a.typeId).localeCompare(typeName(b.typeId)) || a.name.localeCompare(b.name))
    .map((asset) => {
      const items = asset.isFolder ? inView.filter((item) => item.parentId === asset.id) : null;
      const openWork = asset.openWork + (items ?? []).reduce((sum, item) => sum + item.openWork, 0);
      return {
        asset,
        items,
        typeName: typeName(asset.typeId),
        color: typeTone(asset.typeId),
        host: asset.url ? asset.url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "") : null,
        quality: items ? (asset.score ?? averageQuality(items)) : asset.score,
        qualityNote: asset.scoreNote,
        openWork,
        status: assetStatus(items ? averageCompletion(items) : asset.completion, openWork),
      };
    });
  const table = useTable({ features, columns, data: rows });
  const cells = [{ id: null as string | null, name: "All", assets: data.assets }, ...data.types.map((type) => ({ id: type.id as string | null, name: type.name, assets: data.assets.filter((asset) => asset.typeId === type.id) }))];

  if (data.types.length === 0) {
    return (
      <div className="rounded-2xl border border-zk-border bg-zk-surface px-5 py-10 text-center">
        <p className="m-0 font-semibold text-zk-text">No marketing task types yet.</p>
        <p className="m-0 mt-1 text-sm text-zk-muted">An organisation owner or admin can add them in Marketing settings.</p>
      </div>
    );
  }
  return (
    <section aria-label="Assets" className="flex flex-col gap-4 md:flex-row md:items-start">
      {/* A sidebar: All, then the types, each with its icon and how many assets it has; one picks the table's rows. */}
      <ListBox
        aria-label="Asset types"
        selectionMode="single"
        disallowEmptySelection
        selectedKeys={[typeId ?? "all"]}
        onSelectionChange={(keys) => {
          const key = keys === "all" ? "all" : [...keys][0];
          setTypeId(key === "all" || key === undefined ? null : String(key));
        }}
        className="flex shrink-0 flex-col rounded-panel border border-zk-border bg-zk-surface p-1.5 outline-none md:sticky md:top-4 md:w-44"
      >
        {cells.map((cell) => (
          <ListBoxItem
            key={cell.id ?? "all"}
            id={cell.id ?? "all"}
            textValue={cell.name}
            className={({ isSelected, isFocusVisible }) =>
              `flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-[12.5px] text-zk-text outline-none transition ${isSelected ? "bg-zk-chip font-semibold" : "font-medium hover:bg-zk-bg"} ${isFocusVisible ? "ring-2 ring-electric-blue" : ""}`
            }
          >
            {({ isSelected }) => (
              <>
                {/* The type's colour, as the stripe down its rows. */}
                <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: typeTone(cell.id) ?? "var(--zk-border, #e2e2e2)" }} />
                <TypeIcon name={cell.name} />
                <span className="min-w-0 flex-1 truncate" title={`Average quality ${outOfTen(averageQuality(cell.assets) ?? 0)} out of 10`}>{cell.name}</span>
                <span className={`shrink-0 rounded px-1 text-[11px] tabular-nums ${isSelected ? "bg-zk-surface text-zk-text" : "text-zk-muted"}`}>
                  {cell.assets.filter((asset) => !asset.isFolder).length}
                </span>
              </>
            )}
          </ListBoxItem>
        ))}
      </ListBox>
      <div className="flex min-w-0 flex-1 flex-col gap-4">
      {picked && isVideoType(picked.name) && data.videoGuidelines && (
        <VideoGuidelinesForm slug={slug} initial={data.videoGuidelines.value} readOnly={!data.videoGuidelines.canManage} />
      )}
      {/* The table. */}
      <div role="table" aria-label={picked ? `${picked.name} assets` : "Every asset"} className="min-w-0 flex-1 overflow-hidden overflow-x-auto rounded-panel border border-zk-border bg-zk-surface">
        {/* The column names in a thin grey band, as the other tables' headers; each sorts the rows. */}
        <div role="row" className={`grid ${COLUMNS} items-center gap-4 border-b border-zk-border bg-zk-text/[0.07] px-3 py-1 text-[10.5px] text-zk-text2`}>
          {table.getHeaderGroups()[0].headers.map((header, index) => {
            const sorted = header.column.getIsSorted();
            return (
              <span
                key={header.id}
                role="columnheader"
                aria-sort={sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : "none"}
                className={`${index > 0 ? SPLIT : ""} ${header.id === "updated" ? "flex items-center justify-end gap-2" : ""}`}
              >
                <button type="button" onClick={header.column.getToggleSortingHandler()} className={`inline-flex items-center gap-1 rounded hover:text-zk-text ${focus}`}>
                  {String(header.column.columnDef.header)}
                  <span aria-hidden="true" className="w-2 text-zk-muted">{sorted === "asc" ? "↑" : sorted === "desc" ? "↓" : ""}</span>
                </button>
                {header.id === "updated" && picked ? <AddAsset slug={slug} typeId={picked.id} label={newLabel(picked.name)} iconOnly /> : null}
              </span>
            );
          })}
        </div>
        {rows.length === 0 ? (
          <p className="m-0 px-3 py-8 text-center text-[13px] text-zk-muted">Nothing in {picked?.name ?? "the library"} yet. Ask for a page, a post or a video in the box above.</p>
        ) : (
          table.getRowModel().rows.map((row) => <AssetGridRow key={row.id} slug={slug} row={row.original} />)
        )}
      </div>
      </div>
    </section>
  );
}

const rowClass = `grid ${COLUMNS} items-center gap-4 border-b border-zk-divider px-3 py-1.5 text-[11.5px] transition last:border-b-0 hover:bg-zk-bg`;

/** An asset's quality, as one percentage coloured by how good it is; a dash until it is rated. */
function QualityCell({ score, note }: { score: number | null; note: string | null }) {
  return (
    <span role="cell" className="flex min-w-0" title={score === null ? "Not rated yet" : `Quality ${score}%${note ? `: ${note}` : ""}`}>
      {score === null ? (
        <span className="text-zk-muted">–</span>
      ) : (
        <span className="rounded-md px-1.5 py-0.5 font-semibold tabular-nums text-zk-text" style={{ backgroundColor: qualityTone(score) }}>{score}%</span>
      )}
    </span>
  );
}

/**
 * One row, its type's colour down the left edge: an asset, or a folder (#asset-folders) with a folder icon and how
 * many it holds. It opens the asset's or the folder's page.
 */
function AssetGridRow({ slug, row }: { slug: ProjectRef; row: GridRow }) {
  const { asset, items } = row;
  return (
    <Link role="row" href={marketingAssetPath(slug, asset.slug)} style={stripe(row.color)} className={`${rowClass} ${focus}`}>
      <span role="cell" className="flex min-w-0 items-center gap-1.5">
        {items ? (
          <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 shrink-0" fill="#f7c948" stroke="#d99e0b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z" /></svg>
        ) : null}
        <span className="min-w-0 truncate font-semibold text-zk-text">{asset.name}</span>
        {items ? <span className="shrink-0 tabular-nums text-zk-muted">{items.length}</span> : null}
      </span>
      <span role="cell" className="flex min-w-0 items-center gap-1.5 text-zk-muted"><TypeIcon name={row.typeName} /><span className="truncate">{row.typeName}</span></span>
      <span role="cell" className="flex min-w-0 items-center gap-1.5 text-zk-muted">{row.host ? <>{GLOBE}<span className="truncate">{row.host}</span></> : null}</span>
      <QualityCell score={row.quality} note={row.qualityNote} />
      <span role="cell" className="flex min-w-0" title={row.openWork ? `${row.openWork} open ${row.openWork === 1 ? "ticket" : "tickets"}` : "Nothing open"}>
        <StatusPill status={row.status} />
      </span>
      <span role="cell" className="text-right tabular-nums text-zk-text2"><RowAge date={asset.updatedAt} sort="updated" /></span>
    </Link>
  );
}
