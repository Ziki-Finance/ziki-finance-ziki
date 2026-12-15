"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { IDEA_AUTHOR_PARAM, parseIdeaAuthorFilter } from "@/lib/idea-filters";
import { PopoverDialog } from "@/components/ui/popover";
import { Select } from "@/components/ui/select";

/**
 * The small widget beside the Ideas status filters: opens more filters for the
 * list (who wrote it, only mine) and a link to the drafts.
 */
export function IdeasMoreFilters({ draftsHref }: { draftsHref: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [open, setOpen] = useState(false);

  const author = parseIdeaAuthorFilter(searchParams.get(IDEA_AUTHOR_PARAM)) ?? "";
  const mine = searchParams.get("mine") === "created";
  const activeCount = [author, mine ? "mine" : ""].filter(Boolean).length;

  function update(key: string, value: string) {
    const next = new URLSearchParams(searchParams.toString());
    next.delete("page");
    if (value) next.set(key, value);
    else next.delete(key);
    const qs = next.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname);
  }

  function clearAll() {
    const next = new URLSearchParams(searchParams.toString());
    for (const key of [IDEA_AUTHOR_PARAM, "mine", "page"]) next.delete(key);
    const qs = next.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname);
  }

  return (
    <PopoverDialog
      isOpen={open}
      onOpenChange={setOpen}
      label={activeCount ? `More filters (${activeCount} on)` : "More filters"}
      title="More filters"
      trigger={
        <>
          <svg aria-hidden="true" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
            <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" />
            <circle cx="16" cy="6" r="2" />
            <circle cx="10" cy="12" r="2" />
            <circle cx="18" cy="18" r="2" />
          </svg>
          {activeCount ? <span className="tabular-nums">{activeCount}</span> : null}
        </>
      }
      triggerClassName={`relative inline-flex h-5 items-center gap-1 whitespace-nowrap rounded-chip border px-[5px] font-sans text-[11px] font-semibold shadow-none transition-colors ${
        open || activeCount ? "border-blue-300 bg-blue-50 text-blue-700" : "border-zk-border bg-zk-surface text-zk-text2 hover:border-zk-muted hover:bg-zk-chip hover:text-zk-text"
      }`}
      panelClassName="w-64 p-4 text-left font-sans normal-case"
    >
      {(close) => (
        <div className="flex flex-col gap-3">
          <Select
            label="Written by"
            labelClassName="text-[12px] font-semibold text-zk-text2"
            value={author}
            onChange={(value) => update(IDEA_AUTHOR_PARAM, value)}
            options={[{ value: "", label: "Anyone" }, { value: "people", label: "People" }, { value: "agents", label: "Agents" }]}
            triggerClassName="h-8 text-[13px] font-normal"
          />

          <label className="flex items-center gap-2 text-[13px] text-zk-text">
            <input type="checkbox" checked={mine} onChange={(event) => update("mine", event.target.checked ? "created" : "")} className="h-4 w-4 accent-[var(--zk-accent)]" />
            Only my ideas
          </label>

          <div className="flex items-center justify-between border-t border-zk-divider pt-3 text-[12px]">
            <Link href={draftsHref} className="font-semibold text-zk-accent hover:underline" onClick={close}>
              Drafts
            </Link>
            <button type="button" onClick={clearAll} disabled={!activeCount} className="font-semibold text-zk-text2 hover:text-zk-text disabled:opacity-40">
              Clear filters
            </button>
          </div>
        </div>
      )}
    </PopoverDialog>
  );
}
