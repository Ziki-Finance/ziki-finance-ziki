"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { RichText } from "@/components/rich-text";
import { clearProjectNoteOverrideAction, saveProjectNoteSectionAction } from "./actions";

type Section = { section: string; name: string; body: string; source: "organisation" | "project" | "empty" };

export function LayeredSections({ projectId, sections, canEdit }: { projectId: string; sections: Section[]; canEdit: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [draftName, setDraftName] = useState("");
  const [draftBody, setDraftBody] = useState("");
  const save = (section: string, body: string) => start(async () => {
    setError("");
    const result = await saveProjectNoteSectionAction({ projectId, section, body });
    if (result.error) { setError(result.error); return; }
    router.refresh();
  });
  const clear = (section: string) => start(async () => {
    setError("");
    const result = await clearProjectNoteOverrideAction(projectId, section);
    if (result.error) { setError(result.error); return; }
    router.refresh();
  });

  return <div className="space-y-4">
    {sections.map((section) => <section key={section.section} className="rounded-panel border border-zk-border bg-zk-surface p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div><h2 className="m-0 text-base font-bold text-zk-text">{section.name}</h2><p className="m-0 mt-1 text-xs text-zk-muted">{section.source === "project" ? "Project override" : section.source === "organisation" ? "Inherited from organisation" : "No notes yet"}</p></div>
        {canEdit && section.source === "project" ? <button type="button" disabled={pending} onClick={() => clear(section.section)} className="text-xs font-semibold text-zk-accent underline">Use organisation section</button> : null}
      </div>
      {canEdit ? <EditableSection section={section} pending={pending} onSave={save} /> : section.body ? <RichText content={section.body} className="text-sm text-zk-text" /> : <p className="m-0 text-sm text-zk-muted">No notes yet.</p>}
    </section>)}
    {canEdit ? <form className="rounded-panel border border-zk-border bg-zk-surface p-4" onSubmit={(event) => { event.preventDefault(); if (!draftName.trim()) return; start(async () => { setError(""); const result = await saveProjectNoteSectionAction({ projectId, section: draftName, body: draftBody }); if (result.error) { setError(result.error); return; } setDraftName(""); setDraftBody(""); router.refresh(); }); }}>
      <h2 className="m-0 mb-3 text-base font-bold text-zk-text">Add a project section</h2>
      <div className="grid gap-3 sm:grid-cols-[1fr_2fr_auto] sm:items-end">
        <label className="flex flex-col gap-1 text-sm font-semibold">Section name<input value={draftName} onChange={(event) => setDraftName(event.target.value)} placeholder="Release process" className="rounded-lg border border-zk-border bg-zk-bg px-3 py-2 font-normal" /></label>
        <label className="flex flex-col gap-1 text-sm font-semibold">Notes<textarea value={draftBody} onChange={(event) => setDraftBody(event.target.value)} rows={2} className="rounded-lg border border-zk-border bg-zk-bg px-3 py-2 font-normal" /></label>
        <button disabled={pending || !draftName.trim()} className="rounded-lg border border-zk-border px-3 py-2 text-sm font-semibold hover:bg-zk-chip disabled:opacity-50">Add section</button>
      </div>
    </form> : null}
    {error ? <p role="alert" className="m-0 text-sm text-red-600">{error}</p> : null}
  </div>;
}

function EditableSection({ section, pending, onSave }: { section: Section; pending: boolean; onSave: (section: string, body: string) => void }) {
  const [body, setBody] = useState(section.body);
  return <div className="space-y-2">
    <textarea aria-label={`${section.name} notes`} rows={Math.max(4, Math.min(12, (body.match(/\n/g)?.length ?? 0) + 3))} className="w-full rounded-lg border border-zk-border bg-zk-bg px-3 py-2 text-sm text-zk-text" value={body} onChange={(event) => setBody(event.target.value)} />
    <button type="button" disabled={pending} className="rounded-lg border border-zk-border px-3 py-2 text-sm font-semibold hover:bg-zk-chip disabled:opacity-50" onClick={() => onSave(section.section, body)}>Save section</button>
  </div>;
}
