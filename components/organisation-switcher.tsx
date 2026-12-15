"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { selectOrganisationAction } from "@/app/(app)/organisations/actions";
import { OrganisationDialog } from "@/app/(app)/organisations/organisation-dialog";
import { avatarTone } from "@/lib/avatar";
import { DropdownMenu, MenuItem, MenuSeparator } from "@/components/ui/menu";

/** An organisation's mark: its initial on a soft tile, the same colour every time for the same name. */
function OrganisationMark({ name, size = "sm" }: { name: string; size?: "sm" | "xs" }) {
  const initial = name.trim().charAt(0).toUpperCase() || "?";
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center font-bold ${avatarTone(name)} ${
        size === "sm" ? "h-6 w-6 rounded-chip text-[12px]" : "h-5 w-5 rounded-md text-[11px]"
      }`}
    >
      {initial}
    </span>
  );
}

export type OrganisationProject = {
  id: string;
  name: string;
  slug: string;
};

/** An organisation the viewer belongs to and can open from the header. */
export type OrganisationOption = {
  id: string;
  name: string;
  slug: string;
  projects?: OrganisationProject[];
};

export type ExternalProjectChoice = {
  id: string;
  name: string;
  slug: string;
  organisationId: string;
  organisationName: string;
  organisationSlug: string;
};

function visibleName(option: OrganisationOption, shared: boolean): string {
  return shared ? `${option.name} (${option.slug})` : option.name;
}

/**
 * The active organisation in the header. The closed control is only as wide as
 * the current name. Choosing another one submits selectOrganisationAction, the same
 * switch the organisations page uses. The accessible name includes the organisation
 * name on screen (WCAG 2.5.3).
 */
export function OrganisationSwitcher({
  organisationOptions,
  activeOrganisationId,
  externalProjects = [],
  className = "",
  fullWidth = false,
  tone = "default",
}: {
  organisationOptions: OrganisationOption[];
  activeOrganisationId: string | null;
  externalProjects?: ExternalProjectChoice[];
  className?: string;
  fullWidth?: boolean;
  /** "chrome" paints the control for navy chrome. "bar" is the borderless switcher in the app top bar. */
  tone?: "default" | "chrome" | "bar";
}) {
  const chrome = tone === "chrome";
  const bar = tone === "bar";
  const formRef = useRef<HTMLFormElement>(null);
  const [creating, setCreating] = useState(false);

  const params = useParams();
  const currentOrgSlug = params?.org ? String(params.org) : null;

  const externalOrg = currentOrgSlug
    ? externalProjects.find((p) => p.organisationSlug === currentOrgSlug)
    : null;

  const counts = new Map<string, number>();
  for (const option of organisationOptions) {
    const key = option.name.toLocaleLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const shared = (name: string) => (counts.get(name.toLocaleLowerCase()) ?? 0) > 1;

  const selected: OrganisationOption | undefined =
    (currentOrgSlug ? organisationOptions.find((w) => w.slug === currentOrgSlug) : null) ??
    (externalOrg
      ? {
          id: externalOrg.organisationId,
          name: externalOrg.organisationName,
          slug: externalOrg.organisationSlug,
          projects: externalProjects
            .filter((p) => p.organisationSlug === externalOrg.organisationSlug)
            .map((p) => ({ id: p.id, name: p.name, slug: p.slug })),
        }
      : null) ??
    organisationOptions.find((option) => option.id === activeOrganisationId) ??
    organisationOptions[0] ??
    (externalProjects.length > 0
      ? {
          id: externalProjects[0].organisationId,
          name: externalProjects[0].organisationName,
          slug: externalProjects[0].organisationSlug,
          projects: externalProjects
            .filter((p) => p.organisationSlug === externalProjects[0].organisationSlug)
            .map((p) => ({ id: p.id, name: p.name, slug: p.slug })),
        }
      : undefined);

  // No organisation yet: the way in is the organisations page.
  if (!selected) {
    return (
      <Link
        href="/organisations"
        className={`inline-flex h-8 items-center rounded-lg px-2 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 ${
          chrome
            ? "border border-surface-border bg-zk-chip text-porcelain hover:bg-zk-chip"
            : "text-slate-700 hover:bg-slate-100 hover:text-slate-900"
        } ${fullWidth ? "w-full" : ""} ${className}`}
      >
        Organisations
      </Link>
    );
  }

  const selectedLabel = visibleName(selected, shared(selected.name));

  function choose(id: string) {
    if (id === selected?.id) return;
    const form = formRef.current;
    const input = form?.elements.namedItem("organisationId");
    if (!form || !(input instanceof HTMLInputElement)) return;
    input.value = id;
    form.requestSubmit();
  }

  return (
    <div className={`${fullWidth ? "w-full" : "w-max max-w-44"} ${className}`}>
      <form ref={formRef} action={selectOrganisationAction}>
        <input type="hidden" name="organisationId" defaultValue={selected.id} />
        <DropdownMenu
          label={`Active organisation, ${selectedLabel}`}
          namedByTrigger
          placement="bottom start"
          menuClassName={fullWidth ? "min-w-(--trigger-width)" : bar ? "w-60" : "max-w-56"}
          triggerClassName={`inline-flex max-w-full items-center gap-2 border font-medium ${
            bar
              ? "h-[30px] rounded-full border-transparent bg-transparent py-0 pl-1.5 pr-1.5 text-[13px] text-zk-text hover:bg-zk-chip max-sm:pl-0 max-sm:text-base max-sm:font-semibold"
              : chrome
                ? "h-9 rounded-full border-surface-border bg-white/[0.04] py-0 pl-3 pr-2 text-sm text-porcelain hover:bg-white/[0.08]"
                : "h-9 rounded-full border-slate-200 bg-card py-0 pl-3 pr-2 text-xs text-slate-800 hover:bg-slate-50"
          } ${fullWidth ? "w-full justify-between" : ""}`}
          trigger={
            <>
              <span className="sr-only">Active organisation, </span>
              {bar ? <span aria-hidden="true" className="contents"><OrganisationMark name={selected.name} /></span> : null}
              {chrome ? (
                <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
              ) : null}
              {/* In the header on phones only the badge shows; the name is still read out. */}
              <span className={bar ? "truncate max-sm:sr-only" : "truncate"}>{selectedLabel}</span>
              {/* The arrow sits right at the end of the name. */}
              <svg className={`h-3.5 w-3.5 shrink-0 ${bar ? "-ml-1.5 max-sm:ml-0" : ""} ${chrome ? "text-sky-tint/70" : bar ? "text-zk-muted" : "text-slate-400"}`} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                <path
                  fillRule="evenodd"
                  d="M5.22 8.22a.75.75 0 0 1 1.06 0L10 11.94l3.72-3.72a.75.75 0 1 1 1.06 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L5.22 9.28a.75.75 0 0 1 0-1.06Z"
                  clipRule="evenodd"
                />
              </svg>
            </>
          }
        >
          {organisationOptions.map((option) => {
            const label = visibleName(option, shared(option.name));
            const current = option.id === selected.id;
            return (
              <MenuItem key={option.id} textValue={label} onAction={() => choose(option.id)}>
                {bar ? <OrganisationMark name={option.name} size="xs" /> : null}
                <span className={`truncate ${current ? "font-semibold text-zk-accent" : ""}`}>{label}</span>
              </MenuItem>
            );
          })}

          <MenuSeparator />
          <MenuItem href="/discover" textValue="Discover Projects">
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="10" />
              <polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" />
            </svg>
            Discover Projects
          </MenuItem>

          <MenuItem href="/organisations" textValue="Manage organisations">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1.08-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
            </svg>
            Manage organisations
          </MenuItem>

          {/* Opens the create window over this page; there's no trip to the organisations page first. */}
          <MenuItem onAction={() => setCreating(true)} textValue="Add organisation">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true" className="text-zk-accent">
              <path d="M12 5v14M5 12h14" />
            </svg>
            <span className="text-zk-accent">Add organisation</span>
          </MenuItem>
        </DropdownMenu>
      </form>
      {/* Outside the switcher's form: the create window holds a form of its own. */}
      {creating ? <OrganisationDialog mode="create" onClose={() => setCreating(false)} /> : null}
    </div>
  );
}
