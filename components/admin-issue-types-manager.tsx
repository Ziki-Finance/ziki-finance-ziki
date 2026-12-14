"use client";

import { useState, useTransition } from "react";
import {
  createIssueTypeAction,
  deleteIssueTypeAction,
  toggleIssueTypeActiveAction,
  updateIssueTypeAction,
} from "@/app/actions/issue-types";
import { getIssueTypeBadgeClass } from "@/lib/issue-type-styles";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { WORK_FEED_CARD, WORK_FEED_CARD_LIST, WorkFeedSectionBar, WorkFeedSectionTitle } from "@/components/work-feed-layout";
import { DEFAULT_BUG_TEMPLATE, TEMPLATE_MAX } from "@/lib/issue-templates";
import { InUseNotice, type InUse } from "@/components/in-use-notice";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast";

export interface IssueTypeWithCount {
  id: string;
  name: string;
  description: string | null;
  template?: string | null;
  isActive: boolean;
  createdAt: Date | string;
  _count: {
    bugs: number;
  };
}

export function AdminIssueTypesManager({
  types,
  deletedCounts = {},
}: {
  types: IssueTypeWithCount[];
  /** Soft-deleted issues per type, which block deletion but are hidden. */
  deletedCounts?: Record<string, number>;
}) {
  const [inUse, setInUse] = useState<InUse | null>(null);
  const [editingType, setEditingType] = useState<IssueTypeWithCount | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [filter, setFilter] = useState<"all" | "active" | "inactive">("all");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [template, setTemplate] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const confirm = useConfirm();
  const toast = useToast();
  const activeCount = types.filter((type) => type.isActive).length;
  const visibleTypes = types.filter((type) => filter === "all" || type.isActive === (filter === "active"));
  const typeFilters = [
    { id: "all" as const, label: "All types", count: types.length },
    { id: "active" as const, label: "Active", count: activeCount },
    { id: "inactive" as const, label: "Inactive", count: types.length - activeCount },
  ];

  function startCreate() {
    setName("");
    setDescription("");
    setTemplate("");
    setIsActive(true);
    setError(null);
    setEditingType(null);
    setIsCreating(true);
  }

  function startEdit(type: IssueTypeWithCount) {
    setName(type.name);
    setDescription(type.description ?? "");
    setTemplate(type.template ?? "");
    setIsActive(type.isActive);
    setError(null);
    setIsCreating(false);
    setEditingType(type);
  }

  function cancel() {
    setIsCreating(false);
    setEditingType(null);
    setError(null);
  }

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const formData = new FormData();
    formData.set("name", name);
    formData.set("description", description);
    formData.set("template", template);
    formData.set("isActive", String(isActive));

    startTransition(async () => {
      try {
        let result;
        if (editingType) {
          result = await updateIssueTypeAction(editingType.id, formData);
        } else {
          result = await createIssueTypeAction(formData);
        }

        if (result.error) {
          setError(result.error);
        } else {
          cancel();
        }
      } catch {
        setError("An unexpected error occurred. Please try again.");
      }
    });
  }

  function handleToggle(id: string) {
    setError(null);
    startTransition(async () => {
      try {
        const result = await toggleIssueTypeActiveAction(id);
        if (result.error) setError(result.error);
      } catch {
        setError("Failed to update status.");
      }
    });
  }

  async function handleDelete(type: IssueTypeWithCount) {
    if (type._count.bugs > 0) {
      setError(null);
      setInUse({
        id: type.id,
        name: type.name,
        // The list filters types through the tag filter, by name.
        filterValue: type.name,
        total: type._count.bugs,
        deleted: deletedCounts[type.id] ?? 0,
        isActive: type.isActive,
      });
      return;
    }
    setInUse(null);

    const confirmed = await confirm({
      title: `Delete issue type "${type.name}"?`,
      body: "This cannot be undone.",
      confirmLabel: "Delete type",
      tone: "danger",
    });
    if (!confirmed) return;

    setError(null);
    startTransition(async () => {
      try {
        const result = await deleteIssueTypeAction(type.id);
        if (result.error) {
          setError(result.error);
          toast(result.error, "error");
        } else {
          toast(`Issue type "${type.name}" deleted.`);
        }
      } catch {
        setError("Failed to delete type.");
        toast("Failed to delete type.", "error");
      }
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0 space-y-1">
          <h2 className="text-xl font-bold tracking-tight text-zk-text">Issue types</h2>
          <p className="max-w-2xl text-sm text-zk-text2">
            Choose the labels people can use when they file work in this organisation.
          </p>
        </div>
        {!isCreating && !editingType && (
          <Button onClick={startCreate} className="shrink-0">Add issue type</Button>
        )}
      </div>

      {inUse ? (
        <InUseNotice
          inUse={inUse}
          pending={pending}
          onDismiss={() => setInUse(null)}
          onDeactivate={() =>
            startTransition(async () => {
              try {
                const result = await toggleIssueTypeActiveAction(inUse.id);
                if (result.error) {
                  toast(result.error, "error");
                } else {
                  toast(`Issue type “${inUse.name}” deactivated.`);
                  setInUse(null);
                }
              } catch {
                toast("Failed to update status.", "error");
              }
            })
          }
        />
      ) : null}

      {error ? (
        <div
          role="alert"
          className="rounded-panel border border-zk-bad-bd bg-zk-bad-bg p-4 text-sm text-zk-bad-fg"
        >
          {error}
        </div>
      ) : null}

      {(isCreating || editingType) && (
        <div className={`${WORK_FEED_CARD} bg-zk-surface p-4 sm:p-6`}>
          <h2 className="text-lg font-semibold text-zk-text">
            {editingType ? `Edit "${editingType.name}"` : "Create new issue type"}
          </h2>
          <form onSubmit={handleSave} className="mt-4 space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="typeName" className="text-sm font-medium text-zk-text">
                Name
              </label>
              <Input
                id="typeName"
                required
                minLength={2}
                maxLength={50}
                placeholder="e.g. Documentation"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="typeDescription" className="text-sm font-medium text-zk-text">
                Description (optional)
              </label>
              <Textarea
                id="typeDescription"
                rows={2}
                maxLength={300}
                placeholder="Brief description of when to select this type"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="typeTemplate" className="text-sm font-medium text-zk-text">
                Report template (optional)
              </label>
              <Textarea
                id="typeTemplate"
                rows={8}
                maxLength={TEMPLATE_MAX}
                aria-describedby="typeTemplateHelp"
                className="font-mono text-xs"
                placeholder={"### Steps to reproduce\n1.\n\n### Expected\n\n### Actual"}
                value={template}
                onChange={(e) => setTemplate(e.target.value)}
              />
              <div id="typeTemplateHelp" className="flex flex-wrap items-center justify-between gap-2 text-xs text-zk-muted">
                <span>
                  Markdown. Pre-fills the description when a reporter picks this type. Leave
                  empty for no template.
                </span>
                {!template.trim() ? (
                  <button
                    type="button"
                    className="font-medium text-zk-accent underline-offset-2 hover:underline"
                    onClick={() => setTemplate(DEFAULT_BUG_TEMPLATE)}
                  >
                    Use the bug template
                  </button>
                ) : null}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="typeActive"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="h-4 w-4 rounded border-zk-border accent-electric-blue focus-visible:outline-2 focus-visible:outline-electric-blue"
              />
              <label htmlFor="typeActive" className="text-sm text-zk-text2">
                Available for selection when someone files an issue
              </label>
            </div>

            <div className="flex items-center gap-3 pt-2">
              <Button type="submit" disabled={pending}>
                {pending ? "Saving…" : editingType ? "Update type" : "Create type"}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={pending}
                onClick={cancel}
              >
                Cancel
              </Button>
            </div>
          </form>
        </div>
      )}

      <div className={`${WORK_FEED_CARD} space-y-4 bg-zk-surface p-3 sm:p-5`}>
        <div role="group" aria-label="Filter issue types" className="flex w-fit max-w-full flex-wrap items-center gap-0.5 rounded-full bg-zk-bg p-1">
          {typeFilters.map(({ id, label, count }) => (
            <button
              key={id}
              type="button"
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
              className={`inline-flex min-h-8 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[13px] transition focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-electric-blue ${filter === id ? "bg-zk-surface font-semibold text-zk-accent" : "font-medium text-zk-muted hover:text-zk-text"}`}
            >
              {label}
              <span className="rounded-full bg-zk-chip px-1.5 py-px text-[11px] font-semibold tabular-nums text-zk-text2">{count}</span>
            </button>
          ))}
        </div>

        <div role="region" aria-labelledby="issue-types-list-heading" className="space-y-3">
          <WorkFeedSectionBar>
            <WorkFeedSectionTitle id="issue-types-list-heading" count={visibleTypes.length}>
              {filter === "all" ? "Available issue types" : filter === "active" ? "Active issue types" : "Inactive issue types"}
            </WorkFeedSectionTitle>
          </WorkFeedSectionBar>
          {visibleTypes.length > 0 ? (
            <ul className={WORK_FEED_CARD_LIST} aria-label="Issue types">
              {visibleTypes.map((type) => (
                <li key={type.id} className="flex min-w-0 flex-col gap-3 rounded-panel border border-zk-border bg-zk-surface p-3 transition hover:bg-zk-chip sm:flex-row sm:items-center sm:justify-between sm:p-4">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${getIssueTypeBadgeClass(type.name)}`}>{type.name}</span>
                      <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${type.isActive ? "bg-zk-ok-bg text-zk-ok-fg" : "bg-zk-chip text-zk-muted"}`}>
                        {type.isActive ? "Active" : "Inactive"}
                      </span>
                    </div>
                    <p className="m-0 break-words text-sm text-zk-text2">
                      {type.description || "No description"}
                    </p>
                    <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zk-muted">
                      <span>{type._count.bugs} issue{type._count.bugs === 1 ? "" : "s"}</span>
                      {type.template ? <><span aria-hidden="true">·</span><span>Report template included</span></> : null}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 sm:justify-end">
                    <button type="button" disabled={pending} onClick={() => startEdit(type)} className="inline-flex min-h-9 items-center text-[13px] font-medium text-zk-accent underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-electric-blue disabled:opacity-50">
                      Edit
                    </button>
                    <button type="button" disabled={pending} onClick={() => handleToggle(type.id)} className="inline-flex min-h-9 items-center text-[13px] font-medium text-zk-accent underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-electric-blue disabled:opacity-50">
                      {type.isActive ? "Deactivate" : "Activate"}
                    </button>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => handleDelete(type)}
                      aria-label={`Delete issue type ${type.name}`}
                      className={`inline-flex min-h-9 items-center text-[13px] font-medium underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-electric-blue disabled:opacity-50 ${type._count.bugs > 0 ? "text-zk-muted hover:text-zk-text" : "text-zk-bad-fg hover:text-zk-bad-fg"}`}
                    >
                      Delete
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p role="status" className="m-0 rounded-panel bg-zk-bg px-4 py-6 text-center text-sm text-zk-muted">
              {types.length === 0 ? "No issue types yet. Add a type to help people route new work." : `No ${filter} issue types.`}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

