"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { WORK_FEED_CARD_LIST, WorkFeedSectionBar, WorkFeedSectionTitle } from "@/components/work-feed-layout";
import { FIELD_CONTROL, SECONDARY_ACTION } from "@/lib/ui-style";

type View = "mine" | "organisation" | "blocked";

export function AgentDirectory({ mine, organisation, blocked, rowClass, teamHref }: {
  mine: { count: number; content: ReactNode };
  organisation: { id: string; searchText: string; content: ReactNode }[];
  blocked: { count: number; content: ReactNode };
  rowClass: string;
  teamHref?: string;
}) {
  const [view, setView] = useState<View>("mine");
  const [query, setQuery] = useState("");
  const current = view === "blocked" && blocked.count === 0 ? "mine" : view;
  const tabs: { id: View; label: string; count: number }[] = [
    { id: "mine", label: "Your agents", count: mine.count },
    { id: "organisation", label: "Other agents", count: organisation.length },
  ];
  if (blocked.count > 0) tabs.push({ id: "blocked", label: "Blocked", count: blocked.count });
  const search = query.trim().toLocaleLowerCase();
  const visible = organisation.filter((agent) => agent.searchText.toLocaleLowerCase().includes(search));

  return (
    <div className="space-y-4 rounded-panel border border-zk-border bg-zk-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Agent list" className="flex flex-wrap gap-0.5 rounded-panel bg-zk-bg p-1 sm:rounded-full">
          {tabs.map(({ id, label, count }) => (
            <button
              key={id}
              type="button"
              aria-pressed={current === id}
              onClick={() => setView(id)}
              className={`inline-flex min-h-8 items-center gap-1.5 rounded-full px-3 text-[13px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-electric-blue ${current === id ? "bg-zk-surface font-semibold text-zk-accent" : "font-medium text-zk-muted hover:text-zk-text"}`}
            >
              {label}
              <span className="rounded-full bg-zk-chip px-1.5 py-px text-[11px] font-semibold tabular-nums text-zk-text2">{count}</span>
            </button>
          ))}
        </div>
        {teamHref ? <Link href={teamHref} className={`inline-flex ${SECONDARY_ACTION}`}>Manage roles in Team</Link> : null}
      </div>

      {current === "mine" ? mine.content : null}
      {current === "blocked" ? blocked.content : null}
      {current === "organisation" ? (
        <section aria-labelledby="organisation-agents-heading" className="space-y-3">
          {organisation.length > 0 ? (
            <input
              type="search"
              aria-label="Search organisation agents"
              placeholder="Search by agent, role or owner"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className={`${FIELD_CONTROL} h-9 sm:max-w-xs`}
            />
          ) : null}
          <WorkFeedSectionBar>
            <WorkFeedSectionTitle id="organisation-agents-heading" count={visible.length}>Working in this organisation</WorkFeedSectionTitle>
          </WorkFeedSectionBar>
          {visible.length > 0 ? (
            <ul className={WORK_FEED_CARD_LIST}>
              {visible.map(({ id, content }) => <li key={id} className={rowClass}>{content}</li>)}
            </ul>
          ) : (
            <p role="status" className="m-0 rounded-panel bg-zk-bg px-4 py-4 text-sm text-zk-muted">
              {search ? "No agents match your search." : "No other agents work in this organisation yet."}
            </p>
          )}
        </section>
      ) : null}
    </div>
  );
}
