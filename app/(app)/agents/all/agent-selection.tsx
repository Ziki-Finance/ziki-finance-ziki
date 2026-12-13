"use client";

import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import type { BulkRemovalOutcome, BulkRemovalPlan, BulkRemovalReport } from "@/lib/agents/bulk-removal";
import { bulkRemoveAgentsAction, planBulkRemovalAction } from "./actions";

type Selection = { selectable: string[]; picked: ReadonlySet<string>; set: (ids: string[], on: boolean) => void };
const SelectionContext = createContext<Selection | null>(null);

type Place = { id: string; name: string };

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
/** The Select's value for the whole organisation; a project's is its id. */
const ORGANISATION = "organisation";
const CHECKBOX = "h-4 w-4 cursor-pointer align-middle accent-electric-blue-strong disabled:cursor-not-allowed disabled:opacity-40";

/**
 * Choosing agents on All agents and removing them together (#1740). Wraps the table: its checkboxes read the selection
 * from here, and the bar over it says how many are chosen. An organisation admin may choose anyone's agents; anybody
 * else only their own, and only from a project.
 */
export function AgentSelection({ selectable, isAdmin, organisation, projects, children }: {
  selectable: string[];
  isAdmin: boolean;
  organisation: Place;
  projects: Place[];
  children: ReactNode;
}) {
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [open, setOpen] = useState(false);
  // An agent that left the list since is no longer chosen.
  const picked = useMemo(() => new Set(selectable.filter((id) => chosen.has(id))), [selectable, chosen]);
  const set = (ids: string[], on: boolean) =>
    setChosen((before) => {
      const next = new Set(before);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  return (
    <SelectionContext.Provider value={{ selectable, picked, set }}>
      {picked.size > 0 ? (
        <div className="sticky top-16 z-10 flex flex-wrap items-center gap-2 rounded-panel border border-zk-border bg-zk-surface px-4 py-2.5">
          <p role="status" className="m-0 mr-auto text-sm font-semibold text-zk-text">{picked.size} selected</p>
          <Button type="button" variant="ghost" onClick={() => setChosen(new Set())}>Clear</Button>
          <Button type="button" variant="danger-secondary" onClick={() => setOpen(true)}>Remove…</Button>
        </div>
      ) : null}
      {children}
      {open ? (
        <RemovalDialog
          agentIds={[...picked]}
          isAdmin={isAdmin}
          organisation={organisation}
          projects={projects}
          onClose={(done) => {
            setOpen(false);
            if (done) setChosen(new Set());
          }}
        />
      ) : null}
    </SelectionContext.Provider>
  );
}

/** The header's checkbox: all the agents you may remove, or none. */
export function SelectAllAgents() {
  const selection = useContext(SelectionContext);
  const box = useRef<HTMLInputElement>(null);
  const picked = selection?.picked.size ?? 0;
  const all = picked > 0 && picked === selection?.selectable.length;
  const some = picked > 0 && !all;
  useEffect(() => {
    if (box.current) box.current.indeterminate = some;
  }, [some]);
  if (!selection) return null;
  return <input ref={box} type="checkbox" aria-label="Select all agents" className={CHECKBOX} checked={all} onChange={() => selection.set(selection.selectable, !all)} />;
}

export function SelectAgent({ id, name }: Place) {
  const selection = useContext(SelectionContext);
  if (!selection) return null;
  const allowed = selection.selectable.includes(id);
  return (
    <input
      type="checkbox"
      aria-label={`Select ${name}`}
      title={allowed ? undefined : "Only its owner or an organisation admin can remove it"}
      className={CHECKBOX}
      disabled={!allowed}
      checked={selection.picked.has(id)}
      onChange={(event) => selection.set([id], event.target.checked)}
    />
  );
}

function RemovalDialog({ agentIds, isAdmin, organisation, projects, onClose }: {
  agentIds: string[];
  isAdmin: boolean;
  organisation: Place;
  projects: Place[];
  onClose: (done: boolean) => void;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  // The agents chosen when it opened: the list behind may change while it is open.
  const [ids] = useState(agentIds);
  const [scope, setScope] = useState("");
  const [includeOwners, setIncludeOwners] = useState(false);
  const [plan, setPlan] = useState<BulkRemovalPlan | null>(null);
  const [report, setReport] = useState<BulkRemovalReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [removing, startRemoving] = useTransition();
  const projectId = scope === ORGANISATION ? null : scope;

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  // What it would do, read again whenever the place changes; a late answer for an earlier choice is dropped.
  useEffect(() => {
    if (!scope) return;
    let current = true;
    planBulkRemovalAction({ organisationId: organisation.id, projectId, agentIds: ids })
      .then((result) => {
        if (!current) return;
        if (result.ok) setPlan(result.plan);
        else setError(result.error);
      })
      .catch(() => {
        if (current) setError("Couldn't check what this would remove. Try again.");
      });
    return () => {
      current = false;
    };
  }, [scope, projectId, organisation.id, ids]);

  const ownersGoing = includeOwners ? (plan?.owners.filter((owner) => !owner.blocked) ?? []) : [];
  const others = ownersGoing.flatMap((owner) => owner.otherAgents.map((name) => ({ name, owner: owner.name })));
  const agentsGoing = (plan?.agents.filter((agent) => !agent.blocked).length ?? 0) + others.length;
  const nothing = agentsGoing === 0 && ownersGoing.length === 0;

  const remove = () => {
    setError(null);
    startRemoving(async () => {
      try {
        const result = await bulkRemoveAgentsAction({ organisationId: organisation.id, projectId, agentIds: ids, includeOwners });
        if (!result.ok) return setError(result.error);
        setReport(result.report);
        router.refresh();
      } catch {
        setError("Couldn't finish removing them. Close this and check the list before you try again.");
      }
    });
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${id}-title`}
      onClose={() => onClose(report !== null)}
      onCancel={(event) => {
        if (removing) event.preventDefault();
      }}
      className="fixed inset-0 m-auto h-fit max-h-[calc(100dvh-2rem)] w-[calc(100%_-_2rem)] max-w-xl overflow-y-auto rounded-panel border border-zk-border bg-zk-surface p-0 text-zk-text shadow-none backdrop:bg-black/40"
    >
      <div className="flex flex-col gap-4 p-4 sm:p-6" aria-busy={removing}>
        <h2 id={`${id}-title`} className="m-0 text-lg font-bold leading-6">
          {report ? `Removed from ${report.scopeName}` : `Remove ${count(ids.length, "agent")}`}
        </h2>
        {report ? (
          <div role="status" className="flex flex-col gap-4">
            <Outcome what="Agents" outcome={report.agents} />
            <Outcome what="Owners" outcome={report.owners} />
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-scope`} className="text-sm font-semibold">Remove from</label>
              <Select
                id={`${id}-scope`}
                value={scope}
                disabled={removing}
                onChange={(event) => {
                  setPlan(null);
                  setError(null);
                  setScope(event.target.value);
                }}
              >
                <option value="" disabled>Choose a project{isAdmin ? " or the organisation" : ""}</option>
                {isAdmin ? <option value={ORGANISATION}>The whole organisation ({organisation.name})</option> : null}
                {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
              </Select>
            </div>
            {isAdmin ? (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" className={CHECKBOX} checked={includeOwners} disabled={removing} onChange={(event) => setIncludeOwners(event.target.checked)} />
                Remove their owners too
              </label>
            ) : null}
            {scope && !plan && !error ? <p role="status" className="m-0 text-sm text-zk-muted">Checking who this affects…</p> : null}
            {plan ? (
              <>
                <Names title={count(plan.agents.length, "selected agent")} rows={plan.agents.map((agent) => ({ name: agent.name, note: agent.blocked }))} />
                <Names
                  title={`${count(plan.owners.length, "owner")}${includeOwners ? "" : ", staying"}`}
                  rows={plan.owners.map((owner) => ({ name: owner.name, note: includeOwners ? owner.blocked : null }))}
                />
                {others.length ? (
                  <Names
                    title={`${count(others.length, "other agent")} removed with ${ownersGoing.length === 1 ? "the owner" : "the owners"}`}
                    rows={others.map((agent) => ({ name: agent.name, note: `${agent.owner}'s` }))}
                  />
                ) : null}
                <p className="m-0 text-sm text-zk-muted">
                  {scope === ORGANISATION
                    ? `Their keys for ${plan.scopeName} stop working and their open work goes back to Open. They keep working in other organisations.`
                    : `Their open work in ${plan.scopeName} goes back to Open. They keep working in the organisation's other projects.`}
                </p>
              </>
            ) : null}
          </>
        )}
        {error ? <p role="alert" className="m-0 text-sm font-medium text-zk-bad-fg">{error}</p> : null}
        <div className="flex flex-wrap justify-end gap-2">
          {report ? (
            <Button type="button" onClick={() => dialog.current?.close()}>Done</Button>
          ) : (
            <>
              <Button type="button" variant="secondary" disabled={removing} onClick={() => dialog.current?.close()}>Cancel</Button>
              <Button type="button" variant="danger" disabled={removing || !plan || nothing} onClick={remove}>
                {removing
                  ? "Removing…"
                  : nothing
                    ? "Remove"
                    : `Remove ${[agentsGoing ? count(agentsGoing, "agent") : null, ownersGoing.length ? count(ownersGoing.length, "owner") : null].filter(Boolean).join(" and ")}`}
              </Button>
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}

function Names({ title, rows }: { title: string; rows: { name: string; note: string | null }[] }) {
  return (
    <section>
      <h3 className="m-0 mb-1.5 text-sm font-semibold">{title}</h3>
      <ul className="m-0 max-h-40 list-none divide-y divide-zk-divider overflow-y-auto rounded-control border border-zk-border p-0 text-sm">
        {rows.map((row, index) => (
          <li key={index} className="px-3 py-1.5">
            <span className="break-words">{row.name}</span>
            {row.note ? <span className="text-zk-muted"> · {row.note}</span> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Outcome({ what, outcome }: { what: string; outcome: BulkRemovalOutcome }) {
  return (
    <>
      {outcome.removed.length ? <Names title={`${what} removed: ${outcome.removed.length}`} rows={outcome.removed.map((name) => ({ name, note: null }))} /> : null}
      {outcome.blocked.length ? <Names title={`${what} not removed: ${outcome.blocked.length}`} rows={outcome.blocked.map((row) => ({ name: row.name, note: row.reason }))} /> : null}
    </>
  );
}
