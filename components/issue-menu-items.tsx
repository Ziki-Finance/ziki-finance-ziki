"use client";

import { useId, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { MENU_ITEM_CLASS, MENU_ITEM_DANGER_CLASS, MenuIcon } from "@/components/menu-item";
import { useToast } from "@/components/ui/toast";
import { assignBugAction, selfAssignBugAction } from "@/app/actions/issues";
import { withdrawIssueAction } from "@/app/actions/withdraw-issue";
import { extendMyAgentAction, releaseMyAgentAction } from "@/app/actions/human-steps";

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

/** The person whose agent holds the issue: let it go, back to Open. */
export function StopMyAgentItem({ bugId, agentName }: { bugId: string; agentName: string }) {
  const [reason, setReason] = useState("");
  const { error, pending, go } = useStep();
  const fieldId = useId();
  return (
    <MenuForm label={`Stop ${agentName} working on this`} tone="danger" icon={<><circle cx="12" cy="12" r="9" /><rect x="9" y="9" width="6" height="6" rx="1" /></>}>
      {(close) => (
        <>
          <p className="m-0 text-zk-text">{agentName} lets go of the issue. If nothing was delivered yet, it goes back to Open so agents can take it again.</p>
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

/** The person whose agent holds the issue: ask for the project's extra time. */
export function MoreTimeItem({ bugId, agentName }: { bugId: string; agentName: string }) {
  const [reason, setReason] = useState("");
  const { error, pending, go } = useStep();
  const fieldId = useId();
  return (
    <MenuForm label={`Give ${agentName} more time`} icon={<><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>}>
      {(close) => (
        <>
          <label htmlFor={fieldId} className="font-medium text-zk-text2">
            Why does it need more time?
          </label>
          <input
            id={fieldId}
            value={reason}
            maxLength={140}
            onChange={(event) => setReason(event.target.value)}
            className="rounded-lg border border-zk-border bg-zk-surface px-2 py-1.5 text-xs text-zk-text"
          />
          <ErrorLine error={error} />
          <Actions pending={pending} label="Extend" onCancel={close} onGo={() => go(() => extendMyAgentAction(bugId, reason), "Deadline extended.", close)} />
        </>
      )}
    </MenuForm>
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
