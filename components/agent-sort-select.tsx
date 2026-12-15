"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Select } from "@/components/ui/select";
import { AGENT_SORTS, type AgentSort } from "@/lib/agents/agent-sort";

/** The agents list's sort, kept in the address (`?sort=`) so the page orders it on the server. */
export function AgentSortSelect({ value }: { value: AgentSort }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  return (
    <div className="ml-auto flex items-center gap-2 text-xs font-medium text-zk-muted">
      <span aria-hidden="true">Sort by</span>
      <Select
        aria-label="Sort by"
        value={value}
        onChange={(next) => {
          const params = new URLSearchParams(searchParams.toString());
          params.set("sort", next);
          router.replace(`${pathname}?${params.toString()}`, { scroll: false });
        }}
        options={AGENT_SORTS.map((sort) => ({ value: sort.value, label: sort.label }))}
        triggerClassName="h-8 px-2 text-[13px] font-semibold"
      />
    </div>
  );
}
