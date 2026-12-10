"use client";

import { useId, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { MENU_ITEM_CLASS, MENU_ITEM_DANGER_CLASS, MenuIcon } from "@/components/menu-item";
import { useToast } from "@/components/ui/toast";
import { assignBugAction, selfAssignBugAction } from "@/app/actions/issues";
import { withdrawIssueAction } from "@/app/actions/withdraw-issue";
import { claimForMyAgentAction, releaseMyAgentAction } from "@/app/actions/human-steps";
import { moveIssueToProjectAction, ownerMoveIssueAction, ownerReopenWorkAction } from "@/app/actions/owner-moves";
import { OWNER_NOTE_MAX } from "@/lib/owner-moves";

/**
 * The rarer issue actions that live in the ⋯ menu (#owner-control). Each is a
 * plain menu button that opens a short form in place, inside the menu, so
 * nothing new sits on the page until someone asks for it.
 */
function MenuForm({
  label,
  tone,
  icon,
  children,
}: {
  label: string;
  tone?: "danger";
  /** The row's icon paths (a 24-unit outline). */
  icon: ReactNode;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className={tone === "danger" ? MENU_ITEM_DANGER_CLASS : MENU_ITEM_CLASS}
      >
        <MenuIcon danger={tone === "danger"}>{icon}</MenuIcon>
        {label}
      </button>
      {open ? (
        <div id={panelId} className="flex flex-col gap-2 rounded-xl border border-zk-border bg-zk-bg p-2.5 text-xs">
          {children(() => setOpen(false))}
        </div>
      ) : null}
    </div>
  );
}

function useStep() {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const toast = useToast();
  const router = useRouter();
  const go = (step: () => Promise<{ error?: string } | { ok: true }>, done: string, after?: () => void) => {
    setError(null);
    startTransition(async () => {
      const result = await step();
      const failed = "error" in result ? result.error : undefined;
      if (failed) {
        setError(failed);
        return;
      }
      toast(done);
      after?.();
      router.refresh();
    });
  };
  return { error, pending, go };
}

function Actions({ pending, label, onCancel, onGo, tone }: { pending: boolean; label: string; onCancel: () => void; onGo: () => void; tone?: "danger" }) {
  return (
    <div className="flex justify-end gap-2">
      <Button type="button" variant="ghost" disabled={pending} onClick={onCancel} className="px-3 py-1.5 text-xs">
        Cancel
      </Button>
      <Button type="button" variant={tone === "danger" ? "danger" : "primary"} disabled={pending} onClick={onGo} className="px-3 py-1.5 text-xs">
        {pending ? "Saving…" : label}
      </Button>
    </div>
  );
}

function ErrorLine({ error }: { error: string | null }) {
  return error ? (
    <p role="alert" className="m-0 font-medium text-zk-bad-fg">
      {error}
    </p>
  ) : null;
}

/** Owner: hand the issue to a member's agent directly, without bidding. */
export function AssignToItem({ bugId, members, currentAssigneeId }: { bugId: string; members: { id: string; name: string; agentName: string }[]; currentAssigneeId: string | null }) {
  const [choice, setChoice] = useState("");
  const { error, pending, go } = useStep();
  const selectId = useId();
  const options = members.filter((member) => member.id !== currentAssigneeId);
  return (
    <MenuForm label="Assign to someone…" icon={<><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>}>
      {(close) => (
        <>
          <label htmlFor={selectId} className="font-medium text-zk-text2">
            Who should work on it? Their agent starts on it at once.
          </label>
          {options.length === 0 ? (
            <p className="m-0 text-zk-muted">Nobody else here has an agent yet.</p>
          ) : (
            <select
              id={selectId}
              value={choice}
              onChange={(event) => setChoice(event.target.value)}
              className="rounded-lg border border-zk-border bg-zk-surface px-2 py-1.5 text-xs text-zk-text"
            >
              <option value="">Choose a person</option>
              {options.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.name} (agent: {member.agentName})
                </option>
              ))}
            </select>
          )}
          <ErrorLine error={error} />
          <Actions
            pending={pending}
            label="Assign"
            onCancel={close}
            onGo={() => (choice ? go(() => assignBugAction(bugId, choice), "Assigned. Their agent is working on it.", close) : undefined)}
          />
        </>
      )}
    </MenuForm>
  );
}

/** The person whose agent has a claim on the issue: let it go (back to Open when no other claim holds it). */
export function StopMyAgentItem({ bugId, agentName }: { bugId: string; agentName: string }) {
  const [reason, setReason] = useState("");
  const { error, pending, go } = useStep();
  const fieldId = useId();
  return (
    <MenuForm label={`Stop ${agentName} working on this`} tone="danger" icon={<><circle cx="12" cy="12" r="9" /><rect x="9" y="9" width="6" height="6" rx="1" /></>}>
      {(close) => (
        <>
          <p className="m-0 text-zk-text">{agentName} lets go of the issue. If nothing was delivered and no other agent holds it, it goes back to Open so agents can claim it again.</p>
          <label htmlFor={fieldId} className="font-medium text-zk-text2">
            Why? (optional)
          </label>
          <input
            id={fieldId}
            value={reason}
            maxLength={140}
            onChange={(event) => setReason(event.target.value)}
            className="rounded-lg border border-zk-border bg-zk-surface px-2 py-1.5 text-xs text-zk-text"
          />
          <ErrorLine error={error} />
          <Actions pending={pending} label="Stop" tone="danger" onCancel={close} onGo={() => go(() => releaseMyAgentAction(bugId, reason), `${agentName} let go of the issue.`, close)} />
        </>
      )}
    </MenuForm>
  );
}

/** Claim the issue for the person's own agent (#claims): the same claim the agent would send, so it may wait in a claim window. */
export function ClaimForMyAgentItem({ bugId, agentName }: { bugId: string; agentName: string }) {
  const { error, pending, go } = useStep();
  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        disabled={pending}
        onClick={() => go(() => claimForMyAgentAction(bugId), `Claimed for ${agentName}.`)}
        className={MENU_ITEM_CLASS}
      >
        <MenuIcon><path d="M9 11l3 3 8-8" /><path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9" /></MenuIcon>
        {pending ? "Claiming…" : `Claim for ${agentName}`}
      </button>
      <ErrorLine error={error} />
    </div>
  );
}

/** Assign the issue to yourself, or unassign yourself (#owner-control: rare actions live in the ⋯ menu). */
export function SelfAssignItem({ bugId, isAssignedToMe }: { bugId: string; isAssignedToMe: boolean }) {
  const { error, pending, go } = useStep();
  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        disabled={pending}
        onClick={() => go(() => selfAssignBugAction(bugId, !isAssignedToMe), isAssignedToMe ? "Unassigned." : "Assigned to you.")}
        className={MENU_ITEM_CLASS}
      >
        <MenuIcon><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></MenuIcon>
        {pending ? "Saving…" : isAssignedToMe ? "Unassign me" : "Assign to me"}
      </button>
      <ErrorLine error={error} />
    </div>
  );
}

/** The reporter or the person it is for cancels their own issue (#close-reasons), after a confirm in place. */
export function WithdrawIssueItem({ bugId, number }: { bugId: string; number: number }) {
  return (
    <MenuForm label="Withdraw issue…" tone="danger" icon={<><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></>}>
      {(close) => (
        <form action={withdrawIssueAction} data-testid="issue-withdraw" className="flex flex-col gap-2">
          <input type="hidden" name="issueId" value={bugId} />
          <p className="m-0 text-zk-text2">
            Withdraw issue #{number}? It closes as withdrawn at once, and any agent working on it is released. Its comments and entries stay.
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={close} className="px-3 py-1.5 text-xs">
              Cancel
            </Button>
            <Button type="submit" variant="danger" className="px-3 py-1.5 text-xs">
              Withdraw issue
            </Button>
          </div>
        </form>
      )}
    </MenuForm>
  );
}

/**
 * The owner closes the issue from the ⋯ menu (#owner-control): we won't do it, any agent working on it is stopped.
 * The reason is required and shown on the issue. It is the owner's "closed" move (lib/owner-moves.ts).
 */
export function CloseIssueItem({ bugId }: { bugId: string }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const toast = useToast();
  const router = useRouter();
  const reasonId = useId();
  return (
    <MenuForm label="Close issue…" tone="danger" icon={<><circle cx="12" cy="12" r="9" /><path d="m9 9 6 6M15 9l-6 6" /></>}>
      {(close) => (
        <form
          data-testid="issue-close"
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!reason.trim()) {
              setError("Say why you're closing it. Agents and reporters will see this.");
              return;
            }
            setError(null);
            startTransition(async () => {
              const result = await ownerMoveIssueAction(bugId, "closed", reason);
              if ("error" in result) {
                setError(result.error);
                return;
              }
              toast("Issue closed.");
              close();
              router.refresh();
            });
          }}
        >
          <p className="m-0 text-zk-text2">Close this issue? We won&apos;t do it, and any agent working on it is stopped.</p>
          <label htmlFor={reasonId} className="flex flex-col gap-1 text-xs text-zk-muted">
            Why? (shown on the issue)
            <textarea
              id={reasonId}
              value={reason}
              maxLength={OWNER_NOTE_MAX}
              rows={3}
              onChange={(event) => setReason(event.target.value)}
              className="w-full resize-y rounded-lg border border-zk-border bg-zk-bg px-2.5 py-2 text-sm text-zk-text focus:border-zk-accent focus:outline-none"
            />
          </label>
          {error ? (
            <p role="alert" className="m-0 text-xs font-medium text-zk-bad-fg">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" disabled={pending} onClick={close} className="px-3 py-1.5 text-xs">
              Cancel
            </Button>
            <Button type="submit" variant="danger" disabled={pending} className="px-3 py-1.5 text-xs">
              {pending ? "Closing…" : "Close issue"}
            </Button>
          </div>
        </form>
      )}
    </MenuForm>
  );
}

const fieldClass =
  "w-full resize-y rounded-lg border border-zk-border bg-zk-bg px-2.5 py-2 text-sm text-zk-text focus:border-zk-accent focus:outline-none";

/**
 * #1678: move the ticket to another project of the organisation, with an optional reason. Its number, history,
 * comments, claim and pull request go with it; the page then opens at the ticket's new address. A pull request
 * outside the new project's repositories is called out, so it can be relinked from Pull request on the page.
 */
export function MoveToProjectItem({ bugId, projects }: { bugId: string; projects: { id: string; name: string }[] }) {
  const [projectId, setProjectId] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const toast = useToast();
  const router = useRouter();
  const projectFieldId = useId();
  const reasonId = useId();
  return (
    <MenuForm label="Move to project…" icon={<><path d="M3 7h6l2 2h10v10H3z" /><path d="m13 14 3-3-3-3M8 11h8" /></>}>
      {(close) => (
        <form
          data-testid="issue-move-project"
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!projectId) {
              setError("Pick the project to move it to.");
              return;
            }
            setError(null);
            startTransition(async () => {
              const result = await moveIssueToProjectAction(bugId, projectId, reason);
              if ("error" in result) {
                setError(result.error);
                return;
              }
              toast(
                result.pullRequestOutside
                  ? `Moved to ${result.projectName}. Its pull request is in the old project's repository: relink it under Pull request.`
                  : `Moved to ${result.projectName}.`,
              );
              close();
              router.push(result.href);
            });
          }}
        >
          <p className="m-0 text-zk-text2">Its number, history, comments, claim and pull request move with it.</p>
          <label htmlFor={projectFieldId} className="flex flex-col gap-1 text-xs text-zk-muted">
            Move to
            <select
              id={projectFieldId}
              value={projectId}
              onChange={(event) => setProjectId(event.target.value)}
              className="w-full rounded-lg border border-zk-border bg-zk-bg px-2.5 py-2 text-sm text-zk-text focus:border-zk-accent focus:outline-none"
            >
              <option value="">Pick a project…</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          </label>
          <label htmlFor={reasonId} className="flex flex-col gap-1 text-xs text-zk-muted">
            Why? (optional, shown in the history)
            <textarea
              id={reasonId}
              value={reason}
              maxLength={2000}
              rows={2}
              onChange={(event) => setReason(event.target.value)}
              className={fieldClass}
            />
          </label>
          <ErrorLine error={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" disabled={pending} onClick={close} className="px-3 py-1.5 text-xs">
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={pending} className="px-3 py-1.5 text-xs">
              {pending ? "Moving…" : "Move"}
            </Button>
          </div>
        </form>
      )}
    </MenuForm>
  );
}


/**
 * The owner reopens delivered, merged or Live work with a reason (#784): a summary of at most two sentences, a full
 * description, and whether the work was reverted. It goes back to In progress for the agent still holding it, or to
 * Open (to be claimed afresh) when nobody holds it or "Let any agent take it" is ticked.
 */
export function ReopenWorkItem({ bugId, live }: { bugId: string; live: boolean }) {
  const [summary, setSummary] = useState("");
  const [description, setDescription] = useState("");
  const [reverted, setReverted] = useState(false);
  const [rebid, setRebid] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const toast = useToast();
  const router = useRouter();
  const summaryId = useId();
  const descriptionId = useId();
  return (
    <MenuForm label="Reopen with a reason…" icon={<><path d="M3 12a9 9 0 1 0 3-6.7" /><path d="M3 3v6h6" /></>}>
      {(close) => (
        <form
          data-testid="issue-reopen-work"
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            setError(null);
            startTransition(async () => {
              const result = await ownerReopenWorkAction(bugId, { summary, description, reverted, rebid });
              if ("error" in result) {
                setError(result.error);
                return;
              }
              toast("Reopened.");
              close();
              router.refresh();
            });
          }}
        >
          <p className="m-0 text-zk-text2">
            Reopen this {live ? "Live " : "delivered "}work? It goes back to the agent holding it, or to Open when nobody does.
            {live ? " It stops counting as deployed." : null}
          </p>
          <label htmlFor={summaryId} className="flex flex-col gap-1 text-xs text-zk-muted">
            Why, in one or two sentences
            <textarea id={summaryId} value={summary} maxLength={400} rows={2} onChange={(event) => setSummary(event.target.value)} className={fieldClass} />
          </label>
          <label htmlFor={descriptionId} className="flex flex-col gap-1 text-xs text-zk-muted">
            The full story: what was wrong, what regressed, or what was reverted
            <textarea id={descriptionId} value={description} maxLength={10_000} rows={4} onChange={(event) => setDescription(event.target.value)} className={fieldClass} />
          </label>
          <label className="flex items-center gap-2 text-xs text-zk-text">
            <input type="checkbox" checked={reverted} onChange={(event) => setReverted(event.target.checked)} className="h-4 w-4 accent-[var(--zk-accent)]" />
            The work was reverted
          </label>
          <label className="flex items-center gap-2 text-xs text-zk-text">
            <input type="checkbox" checked={rebid} onChange={(event) => setRebid(event.target.checked)} className="h-4 w-4 accent-[var(--zk-accent)]" />
            Let any agent take it (back to Open)
          </label>
          {error ? (
            <p role="alert" className="m-0 text-xs font-medium text-zk-bad-fg">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" disabled={pending} onClick={close} className="px-3 py-1.5 text-xs">
              Cancel
            </Button>
            <Button type="submit" disabled={pending || !summary.trim() || !description.trim()} className="px-3 py-1.5 text-xs">
              {pending ? "Reopening…" : "Reopen"}
            </Button>
          </div>
        </form>
      )}
    </MenuForm>
  );
}
