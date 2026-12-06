"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AGENT_SORTS, type AgentSort } from "@/lib/agents/agent-sort";

/** The agents list's sort, kept in the address (`?sort=`) so the page orders it on the server. */
export function AgentSortSelect({ value }: { value: AgentSort }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  return (
    <label className="ml-auto flex items-center gap-2 text-xs font-medium text-zk-muted">
      Sort by
      <select
        value={value}
        onChange={(event) => {
          const params = new URLSearchParams(searchParams.toString());
          params.set("sort", event.target.value);
          router.replace(`${pathname}?${params.toString()}`, { scroll: false });
        }}
        className="h-8 rounded-control border border-zk-border bg-zk-surface px-2 text-[13px] font-semibold text-zk-text focus:border-electric-blue focus:outline-none focus:ring-2 focus:ring-electric-blue/20"
      >
        {AGENT_SORTS.map((sort) => (
          <option key={sort.value} value={sort.value}>
            {sort.label}
          </option>
        ))}
      </select>
    </label>
  );
}
