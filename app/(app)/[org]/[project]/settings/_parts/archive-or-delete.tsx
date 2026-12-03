import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { Button } from "@/components/ui/button";
import { deleteProjectAction, setProjectArchivedAction } from "@/app/(app)/projects/actions";
import { SETTINGS_CARD } from "./settings-project";

/** Settings › Details › Archive or delete (#project-settings): shown to the organisation's owners only. */
export function ArchiveOrDelete({ project }: { project: { id: string; name: string; archivedAt: Date | null; _count: { bugs: number } } }) {
  return (
    <section className={SETTINGS_CARD} aria-labelledby="archive-heading">
      <div className="flex flex-col gap-1">
        <h2 id="archive-heading" className="m-0 text-lg font-bold text-zk-text">Archive or delete</h2>
        <span className="text-[13px] text-zk-muted">Only the organisation&apos;s owners can archive, restore or delete a project.</span>
      </div>
      <div className="flex flex-col gap-2 rounded-xl border border-zk-border p-4">
        <h3 className="m-0 text-sm font-bold text-zk-text">{project.archivedAt ? "Restore the project" : "Archive the project"}</h3>
        <p className="m-0 text-[13px] text-zk-muted">
          {project.archivedAt
            ? "It comes back to the project switcher, with its issues."
            : "It leaves the project switcher and can’t be selected. Its issues stay, and you can restore it later."}
        </p>
        <form action={setProjectArchivedAction} className="self-start">
          <input type="hidden" name="projectId" value={project.id} />
          <input type="hidden" name="archived" value={project.archivedAt ? "false" : "true"} />
          {project.archivedAt ? (
            <Button type="submit" variant="secondary">Restore project</Button>
          ) : (
            <ConfirmSubmitButton
              variant="secondary"
              confirm={{
                title: `Archive ${project.name}?`,
                body: "It leaves the project switcher and can’t be selected. Its issues stay, and you can restore it later.",
                confirmLabel: "Archive project",
              }}
            >
              Archive project
            </ConfirmSubmitButton>
          )}
        </form>
      </div>
      <form action={deleteProjectAction} className="flex flex-col gap-2 rounded-xl border border-zk-bad-bd bg-zk-bad-soft/40 p-4">
        <input type="hidden" name="projectId" value={project.id} />
        <h3 className="m-0 text-sm font-bold text-zk-bad-fg">Delete the project</h3>
        <p className="m-0 text-[13px] text-zk-text2">
          {project._count.bugs > 0
            ? `It has ${project._count.bugs === 1 ? "1 issue" : `${project._count.bugs} issues`}, so it can’t be deleted. Archive it instead.`
            : "It has no issues, so it can be deleted for good. This can’t be undone."}
        </p>
        {project._count.bugs === 0 ? (
          <>
            <label htmlFor="confirm-delete" className="text-xs font-medium text-zk-text2">Type {project.name} to confirm</label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                id="confirm-delete"
                name="confirmName"
                placeholder={project.name}
                autoComplete="off"
                required
                className="min-w-0 flex-1 rounded-xl border border-zk-border bg-zk-surface px-3 py-2 text-sm text-zk-text"
              />
              <Button type="submit" variant="danger-secondary">Delete project</Button>
            </div>
          </>
        ) : null}
      </form>
    </section>
  );
}
