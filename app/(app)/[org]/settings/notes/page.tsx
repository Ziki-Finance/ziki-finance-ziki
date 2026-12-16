import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { LAYERED_NOTE_SECTIONS } from "@/lib/layered-notes";
import { loadOrg } from "../org-context";
import { OrgPageHeader, OrgMessages, orgCard } from "../org-ui";
import { saveOrganisationNoteSection } from "./actions";

export const metadata = { title: "Organisation notes" };

export default async function OrganisationNotesPage({ searchParams }: { searchParams: Promise<{ section?: string; notice?: string; error?: string }> }) {
  const [{ org }, params] = await Promise.all([loadOrg(), searchParams]);
  if (!org) notFound();
  const sections = await prisma.organisationNoteSection.findMany({ where: { organisationId: org.id }, orderBy: { section: "asc" } });
  const byKey = new Map(sections.map((section) => [section.section, section]));
  const known = new Map(LAYERED_NOTE_SECTIONS.map((section) => [section.key, section]));
  const all = new Set([...known.keys(), ...byKey.keys()]);
  const items = [...all].map((key) => ({ key, name: byKey.get(key)?.name ?? known.get(key)?.name ?? key.split("-").map((word) => word[0].toUpperCase() + word.slice(1)).join(" "), body: byKey.get(key)?.body ?? "" }))
    .sort((a, b) => (a.key === "website-structure" ? -1 : b.key === "website-structure" ? 1 : a.name.localeCompare(b.name)));

  return <div className="space-y-5">
    <OrgPageHeader title="Organisation notes">Shared project context lives here. Projects inherit each section and can override only the sections that differ.</OrgPageHeader>
    <OrgMessages notice={params.notice} error={params.error} />
    {items.map((section) => <section key={section.key} className={`${orgCard} space-y-3`}>
      <div><h2 className="m-0 text-base font-bold text-zk-text">{section.name}</h2><p className="m-0 mt-1 text-xs text-zk-muted">This section is inherited by projects unless a project overrides it.</p></div>
      <form action={saveOrganisationNoteSection} className="space-y-3">
        <input type="hidden" name="section" value={section.key} />
        <textarea name="body" aria-label={`${section.name} notes`} defaultValue={section.body} readOnly={!org.admin} rows={Math.max(4, Math.min(12, section.body.split("\n").length + 2))} className="w-full rounded-lg border border-zk-border bg-zk-bg px-3 py-2 text-sm text-zk-text read-only:opacity-80" placeholder={`Add ${section.name.toLowerCase()} notes`} />
        <p className="m-0 text-xs text-zk-muted">{byKey.has(section.key) ? `Last updated by ${byKey.get(section.key)!.editorName}` : "No organisation notes in this section yet."}</p>
        {org.admin ? <button className="rounded-lg border border-zk-border px-3 py-2 text-sm font-semibold hover:bg-zk-chip">Save section</button> : null}
      </form>
    </section>)}
    {org.admin ? <form action={saveOrganisationNoteSection} className={`${orgCard} flex flex-wrap items-end gap-3`}>
      <label className="flex min-w-48 flex-1 flex-col gap-1 text-sm font-semibold">Add a section<input name="section" required pattern="[A-Za-z0-9][A-Za-z0-9 -]{1,78}" placeholder="For example, Release process" className="rounded-lg border border-zk-border bg-zk-bg px-3 py-2 font-normal" /></label>
      <label className="flex min-w-64 flex-[2] flex-col gap-1 text-sm font-semibold">Notes<textarea name="body" required rows={2} className="rounded-lg border border-zk-border bg-zk-bg px-3 py-2 font-normal" /></label>
      <button className="rounded-lg border border-zk-border px-3 py-2 text-sm font-semibold hover:bg-zk-chip">Add section</button>
    </form> : null}
  </div>;
}
