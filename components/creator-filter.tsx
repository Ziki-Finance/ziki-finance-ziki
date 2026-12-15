"use client";

import { useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CREATOR_PARAM } from "@/lib/idea-filters";
import { PopoverDialog } from "@/components/ui/popover";

type Person = { id: string; name: string };

/**
 * The Creator filter on the ideas and issues lists (#1613): search for a person and pick them to see only what they
 * filed (an agent's filings count as its reporter's). It sets `?creator=` alongside the other filters; Clear shows
 * every creator again.
 */
export function CreatorFilter({ people }: { people: Person[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [query, setQuery] = useState("");

  const currentId = searchParams.get(CREATOR_PARAM);
  const current = currentId ? people.find((person) => person.id === currentId) ?? null : null;
  const matches = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return (needle ? people.filter((person) => person.name.toLocaleLowerCase().includes(needle)) : people).slice(0, 30);
  }, [people, query]);

  function pick(id: string | null) {
    const next = new URLSearchParams(searchParams.toString());
    next.delete("page");
    if (id) next.set(CREATOR_PARAM, id);
    else next.delete(CREATOR_PARAM);
    const qs = next.toString();
    setQuery("");
    router.push(qs ? `${pathname}?${qs}` : pathname);
  }

  return (
    <span className="inline-flex items-center">
      <PopoverDialog
        label="Filter by creator"
        trigger={<span data-testid="creator-filter">{current ? `Creator: ${current.name}` : "Creator"}</span>}
        triggerClassName={`inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-lg border px-2.5 text-[13px] font-medium transition-colors ${
          current ? "border-blue-300 bg-blue-50 text-blue-700" : "border-zk-border bg-zk-surface text-zk-text2 hover:bg-zk-chip hover:text-zk-text"
        } ${current ? "rounded-r-none border-r-0" : ""}`}
        panelClassName="w-64 p-3 text-left font-sans normal-case"
      >
        {(close) => (
          <div className="flex flex-col gap-2">
            <input
              // Focus the search as the panel opens.
              ref={(input) => input?.focus({ preventScroll: true })}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search people"
              aria-label="Search people"
              className="h-8 w-full rounded-lg border border-zk-border bg-zk-surface px-2 text-[13px] text-zk-text focus:border-electric-blue-strong focus:outline-none"
            />
            <ul className="m-0 max-h-64 list-none overflow-y-auto p-0" role="listbox" aria-label="People">
              <li>
                <button type="button" role="option" aria-selected={!current} onClick={() => { close(); pick(null); }} className="w-full rounded-lg px-2 py-1.5 text-left text-[13px] text-zk-text2 hover:bg-zk-chip">
                  Everyone
                </button>
              </li>
              {matches.map((person) => (
                <li key={person.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={person.id === currentId}
                    onClick={() => { close(); pick(person.id); }}
                    className={`w-full rounded-lg px-2 py-1.5 text-left text-[13px] hover:bg-zk-chip ${person.id === currentId ? "font-semibold text-zk-text" : "text-zk-text"}`}
                  >
                    {person.name}
                  </button>
                </li>
              ))}
              {matches.length === 0 ? <li className="px-2 py-1.5 text-[13px] text-zk-muted">Nobody matches.</li> : null}
            </ul>
          </div>
        )}
      </PopoverDialog>
      {current ? (
        <button
          type="button"
          onClick={() => pick(null)}
          aria-label={`Clear the Creator filter (${current.name})`}
          title="Show every creator"
          className="inline-flex h-8 items-center rounded-lg rounded-l-none border border-blue-300 bg-blue-50 px-2 text-[13px] text-blue-700 hover:bg-blue-100"
        >
          ×
        </button>
      ) : null}
    </span>
  );
}
