"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { orgPath, type ProjectRef } from "@/lib/project-paths";
import { SETTINGS_SECTIONS } from "@/lib/settings-sections";

const ICONS = {
  organisation: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-2.82 1.17V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-2.9-1.18l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 3.17 14H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.18-2.9l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 10 3.17V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 2.82 1.18l.06-.06a2 2 0 1 1 2.83 2.83l.06.06A1.65 1.65 0 0 0 20.83 10H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z",
  team: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75",
  agents: "M4 8h16v12H4zM12 4v4M9 14h.01M15 14h.01",
  projects: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  types: "M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8zM7.5 7.5h.01",
  usage: "M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6",
  plan: "M3 7h18v12H3zM3 11h18M7 15h4",
  review: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
  integrations: "M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71",
  notes: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h8",
  archive: "M3 4h18v4H3zM5 8v12h14V8M10 12h4",
} as const;

const ORGANISATION_ITEMS = [
  { key: "general", label: "Details", icon: ICONS.organisation },
  { key: "plan", label: "Plan", icon: ICONS.plan },
  { key: "team", label: "Team", icon: ICONS.team },
  { key: "agents", label: "Agents", icon: ICONS.agents },
  { key: "projects", label: "Projects", icon: ICONS.projects },
  { key: "types", label: "Issue types", icon: ICONS.types },
  { key: "integrations", label: "Integrations", icon: ICONS.integrations },
  { key: "review", label: "Ticket review", icon: ICONS.review },
  { key: "notes", label: "Notes", icon: ICONS.notes },
  { key: "usage", label: "LLM usage", icon: ICONS.usage },
  { key: "lifecycle", label: "Archive or delete", icon: ICONS.archive, ownerOnly: true },
] as const;

function NavIcon({ path, filled = false }: { path: string; filled?: boolean }) {
  return (
    <svg className="settings-nav-icon" width="16" height="16" viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={path} />
    </svg>
  );
}

export function SettingsNav({
  orgRef,
  pendingJoinCount = 0,
  canManageOrganisation = false,
}: {
  orgRef: ProjectRef | string | null;
  pendingJoinCount?: number;
  canManageOrganisation?: boolean;
}) {
  const pathname = (usePathname() ?? "").replace(/\/+$/, "") || "/";
  const params = useSearchParams();
  const accountSection = params.get("section") ?? "account";
  const organisationHref = orgRef ? orgPath(orgRef) : null;
  const organisationSectionHref = (value: string) => orgRef ? orgPath(orgRef, value) : "";
  const onOrganisation = Boolean(organisationHref && pathname.startsWith(organisationHref));
  const onAccount = pathname === "/settings";

  const organisationItemHref = (key: (typeof ORGANISATION_ITEMS)[number]["key"]) => {
    if (!organisationHref) return "";
    if (key === "general") return organisationHref;
    if (key === "usage" || key === "plan" || key === "review" || key === "lifecycle") return `${organisationHref}?section=${key}`;
    return organisationSectionHref(key);
  };

  const organisationItemCurrent = (key: (typeof ORGANISATION_ITEMS)[number]["key"]) => {
    if (!organisationHref) return false;
    if (key === "general") return pathname === organisationHref && (!params.get("section") || params.get("section") === "general");
    if (key === "usage" || key === "plan" || key === "review" || key === "lifecycle") return pathname === organisationHref && params.get("section") === key;
    const href = organisationSectionHref(key);
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  return (
    <nav aria-label="Settings" className="settings-navigation settings-primary-navigation">
      <div className="settings-sidebar-groups">
        <section className="settings-sidebar-group" aria-labelledby="settings-account-group">
          <h2 id="settings-account-group" className="settings-navigation-group-label">Personal</h2>
          <ul className="settings-sidebar-list">
            {SETTINGS_SECTIONS.map((item) => {
              const current = onAccount && accountSection === item.id;
              return (
                <li key={item.id}>
                  <Link href={`/settings?section=${item.id}`} aria-current={current ? "page" : undefined} className="settings-nav-link">
                    <NavIcon path={item.icon} filled={item.id === "security" && current} /><span>{item.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>

        {organisationHref ? (
          <section className="settings-sidebar-group" aria-labelledby="settings-organisation-group">
            <h2 id="settings-organisation-group" className="settings-navigation-group-label">Organisation</h2>
            <ul className="settings-sidebar-list">
              {ORGANISATION_ITEMS.filter((item) => !("ownerOnly" in item) || !item.ownerOnly || canManageOrganisation).map((item) => {
                const current = onOrganisation && organisationItemCurrent(item.key);
                return (
                  <li key={item.key}>
                    <Link href={organisationItemHref(item.key)} aria-current={current ? "page" : undefined} className="settings-nav-link">
                      <NavIcon path={item.icon} /><span>{item.label}</span>
                      {item.key === "team" && pendingJoinCount > 0 ? (
                        <span className="settings-nav-count">{pendingJoinCount}<span className="sr-only"> pending join requests</span></span>
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}
      </div>
    </nav>
  );
}
