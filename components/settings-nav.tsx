"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { orgPath, type ProjectRef } from "@/lib/project-paths";
import { SETTINGS_SECTIONS } from "@/lib/settings-sections";

/** The organisation's settings, one page each under /<org>/old_settings (#org-settings). */
const ORG_SECTIONS = [
  { section: "", label: "General", icon: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-2.82 1.17V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-2.9-1.18l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 3.17 14H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.18-2.9l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 10 3.17V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 2.82 1.18l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 20.83 10H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" },
  { section: "team", label: "Team", icon: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" },
  { section: "agents", label: "Agents", icon: "M4 8h16v12H4zM12 4v4M9 14h.01M15 14h.01" },
  { section: "projects", label: "Projects", icon: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" },
  { section: "types", label: "Issue types", icon: "M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8zM7.5 7.5h.01" },
  // #workflow-gates: what ideas and new issues wait for, which projects follow unless they set their own.
  { section: "workflow", label: "Workflow", icon: "M5 3v4M3 5h4M6 17v4M4 19h4M13 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z" },
  // #deeper-testing: what every project must prove. Owners only.
  { section: "checks", label: "Checks", icon: "M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11", ownerOnly: true },
] as const;

/**
 * One sidebar for all settings: yours (/settings) and, below them, your
 * organisation's. /settings and the organisation pages both show it, so they
 * read as one Settings area.
 */
export function SettingsNav({ orgRef, pendingJoinCount = 0, owner = false }: { orgRef: ProjectRef | string | null; pendingJoinCount?: number; owner?: boolean }) {
  const pathname = (usePathname() ?? "").replace(/\/+$/, "") || "/";
  const params = useSearchParams();
  const onSettings = pathname === "/settings";
  const section = params.get("section") ?? "account";

  return (
    <nav aria-label="Settings sections" className="settings-navigation">
      {SETTINGS_SECTIONS.map((item) => {
        const on = onSettings && section === item.id;
        return (
          <Link
            key={item.id}
            href={`/settings?section=${item.id}`}
            aria-current={on ? "page" : undefined}
            className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-zk-text transition ${
              on ? "bg-zk-tint" : "bg-transparent hover:bg-zk-chip"
            }`}
          >
            <span
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                on ? "bg-electric-blue-strong text-white" : "bg-zk-chip text-zk-text2"
              }`}
            >
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d={item.icon} />
              </svg>
            </span>
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-sm font-bold">{item.label}</span>
              <span className="text-xs font-medium text-zk-muted">{item.hint}</span>
            </span>
          </Link>
        );
      })}

      {orgRef ? (
        <div className="col-span-full mt-2 border-t border-zk-divider px-1 pt-3">
          <p className="px-2 pb-1 text-[11px] font-bold uppercase tracking-[0.06em] text-zk-muted">
            Organisation
          </p>
          <ul className="m-0 list-none p-0">
            {ORG_SECTIONS.filter((item) => owner || !("ownerOnly" in item)).map((item) => {
              const href = orgPath(orgRef, item.section);
              const on = item.section === "" ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
              return (
                <li key={item.label}>
                  <Link
                    href={href}
                    aria-current={on ? "page" : undefined}
                    className={`flex min-h-9 items-center gap-2.5 rounded-control px-2.5 text-sm transition ${
                      on ? "bg-zk-tint font-bold text-zk-accent" : "font-medium text-zk-text2 hover:bg-zk-chip hover:text-zk-text"
                    }`}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
                      <path d={item.icon} />
                    </svg>
                    {item.label}
                    {item.section === "team" && pendingJoinCount > 0 ? (
                      <span className="ml-auto inline-flex h-4 min-w-4 items-center justify-center rounded-control bg-electric-blue-strong px-1 text-[11px] font-semibold text-white">
                        {pendingJoinCount}
                        <span className="sr-only"> pending join requests</span>
                      </span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </nav>
  );
}
