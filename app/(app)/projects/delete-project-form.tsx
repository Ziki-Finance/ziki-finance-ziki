"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { deleteProjectAction } from "./actions";

/** What deleting takes with it, in a sentence. */
export function deleteProjectWarning(issues: number): string {
  return issues > 0
    ? `It goes for good with its ${issues === 1 ? "1 issue" : `${issues.toLocaleString()} issues`} and everything on them: comments, files, claims, deliveries and history. This can’t be undone.`
    : "It goes for good. This can’t be undone.";
}

/**
 * Delete a project for good (#project-settings): what goes with it, then its name typed to confirm. Owners only; the
 * action checks again.
 */
export function DeleteProjectForm({ project }: { project: { id: string; name: string; issues: number } }) {
  const inputId = useId();
  return (
    <form action={deleteProjectAction} className="flex flex-col gap-2">
      <input type="hidden" name="projectId" value={project.id} />
      <p className="m-0 text-[13px] text-zk-text2">{deleteProjectWarning(project.issues)}</p>
      <label htmlFor={inputId} className="text-xs font-medium text-zk-text2">Type {project.name} to confirm</label>
      <div className="flex flex-wrap items-center gap-2">
        <input
          id={inputId}
          name="confirmName"
          placeholder={project.name}
          autoComplete="off"
          required
          className="min-w-0 flex-1 rounded-xl border border-zk-border bg-zk-surface px-3 py-2 text-sm text-zk-text"
        />
        <Button type="submit" variant="danger-secondary">Delete project</Button>
      </div>
    </form>
  );
}

/** A project row's Delete (Settings › Projects): opens under the row to what goes with it and the name typed to confirm. */
export function DeleteProjectRow({ project }: { project: { id: string; name: string; issues: number } }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="inline-flex h-9 shrink-0 items-center rounded-full border border-zk-bad-bd bg-zk-surface px-3.5 text-xs font-semibold text-zk-bad-fg hover:bg-zk-bad-soft focus-visible:outline-2 focus-visible:outline-electric-blue"
      >
        {open ? "Cancel" : "Delete"}
      </button>
      {open ? (
        <div className="basis-full rounded-xl border border-zk-bad-bd bg-zk-bad-soft/40 p-4">
          <DeleteProjectForm project={project} />
        </div>
      ) : null}
    </>
  );
}
