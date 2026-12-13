"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { ReproductionResult, TicketDomain, TicketSeverity } from "@prisma/client";
import { recordReproductionAction } from "@/app/actions/issues";
import { triageAction } from "@/app/actions/issue-triage";
import { LocalTime } from "@/components/local-time";
import { ChevronDownIcon } from "@/components/editor-icons";
import { TriageIcons } from "@/components/triage-icons";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { PILL_TONES, type PillTone } from "@/lib/pill-tones";
import { PRIORITY_LABELS } from "@/lib/priority";
import {
  DOMAIN_LABELS, DOMAINS, REPRODUCTION_LABELS, REPRODUCTION_RESULTS, SEVERITIES, SEVERITY_LABELS, TRIAGE_PRIORITIES, TRIAGE_PRIORITY_LEVEL, type TriagePriority,
} from "@/lib/triage-labels";

type Person = { id: string; name: string | null } | null;

export type TriageCardView = {
  pending: boolean;
  type: { id: string; name: string | null } | null;
  priority: TriagePriority | null;
  severity: TicketSeverity | null;
  domain: TicketDomain | null;
  triagedAt: Date | null;
  triagedBy: Person;
  triagedByAgent: Person;
  reproduction: ReproductionResult | null;
  reproductions: { id: string; result: ReproductionResult; createdAt: Date; user: Person; agent: Person; comment: { id: string; summary: string | null; body: string } | null }[];
};

const priorityLabel = (priority: TriagePriority) => PRIORITY_LABELS[TRIAGE_PRIORITY_LEVEL[priority]];
const who = (person: Person, agent: Person) => (agent?.name ? `${agent.name}${person?.name ? ` (for ${person.name})` : ""}` : person?.name ?? "Someone");

/** The small state pill on the card, the same everywhere triage shows. */
export function TriagePill({ tone, children }: { tone: PillTone; children: React.ReactNode }) {
  return <span className="inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11.5px] font-semibold leading-4" style={PILL_TONES[tone]}>{children}</span>;
}

const RESULT_TONE: Record<ReproductionResult, PillTone> = { reproduced: "red", not_reproduced: "grey", not_relevant: "grey" };

/** What the comment starts as: there is usually no more to say when it isn't relevant. */
const STARTING_COMMENT: Partial<Record<ReproductionResult, string>> = { not_relevant: "There is nothing to reproduce on this ticket." };

/**
 * A ticket's Triage card. Closed, it is one line of icons: what was set, or that triage is pending. Open, it has the type,
 * priority, severity and domain, to set while the ticket is Open, then whether it was reproduced, with every result.
 * Until the first three are set the ticket is Triage pending.
 */
export function TriageCard({ bugId, triage, types, canTriage, canReproduce }: {
  bugId: string;
  triage: TriageCardView;
  types: { id: string; name: string }[];
  /** They may work in the project, and the ticket is Open. */
  canTriage: boolean;
  canReproduce: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const panelId = useId();
  const showForm = canTriage && (triage.pending || editing);
  const rows: [string, string | null][] = [
    ["Type", triage.type?.name ?? null],
    ["Priority", triage.priority ? priorityLabel(triage.priority) : null],
    ["Severity", triage.severity ? SEVERITY_LABELS[triage.severity] : null],
    ["Domain", triage.domain ? DOMAIN_LABELS[triage.domain] : null],
  ];
  return (
    <section aria-label="Triage" data-testid="triage-card" className="rounded-panel border border-zk-border bg-zk-surface">
      <h2 className="m-0">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen(!open)}
          className="flex w-full cursor-pointer items-center gap-2 rounded-panel px-4 py-3 text-left focus-visible:outline-2 focus-visible:outline-electric-blue"
        >
            <span className="mr-auto text-xs font-bold uppercase tracking-[0.08em] text-zk-muted">Triage</span>
            {!open ? <TriageIcons {...triage} /> : triage.pending ? <TriagePill tone="yellow">Triage pending</TriagePill> : null}
            <ChevronDownIcon className={`h-4 w-4 shrink-0 text-zk-muted transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
      </h2>
      {open ? (
      <div id={panelId} className="flex flex-col gap-3 px-4 pb-3.5">
      {showForm ? (
        <TriageForm bugId={bugId} triage={triage} types={types} onDone={() => setEditing(false)} />
      ) : (
        <>
          <dl className="m-0 flex flex-col gap-1.5">
            {rows.map(([label, value]) => (
              <div key={label} className="flex items-center gap-3 text-xs">
                <dt className="w-16 shrink-0 text-zk-muted">{label}</dt>
                <dd className={`m-0 ${value ? "font-semibold text-zk-text" : "text-zk-muted"}`}>{value ?? "Not set"}</dd>
              </div>
            ))}
          </dl>
          {triage.triagedAt ? (
            <p className="m-0 text-xs text-zk-muted">Triaged by {who(triage.triagedBy, triage.triagedByAgent)}, <LocalTime date={triage.triagedAt} /></p>
          ) : null}
          {canTriage ? (
            <button type="button" onClick={() => setEditing(true)} className="cursor-pointer self-start rounded-sm text-xs font-semibold text-zk-text2 hover:underline focus-visible:outline-2 focus-visible:outline-electric-blue">Change</button>
          ) : null}
        </>
      )}
      <Reproductions bugId={bugId} triage={triage} canReproduce={canReproduce} />
      </div>
      ) : null}
    </section>
  );
}

function TriageForm({ bugId, triage, types, onDone }: { bugId: string; triage: TriageCardView; types: { id: string; name: string }[]; onDone: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [type, setType] = useState(types.some((item) => item.id === triage.type?.id) ? triage.type!.id : "");
  const [priority, setPriority] = useState<TriagePriority | "">(triage.priority ?? "");
  const [severity, setSeverity] = useState<TicketSeverity | "">(triage.severity ?? "");
  const [domain, setDomain] = useState<TicketDomain | "">(triage.domain ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!type || !priority || !severity) return setError("Choose a type, a priority and a severity.");
        setError(null);
        startTransition(async () => {
          const result = await triageAction(bugId, { type, priority, severity, domain: domain || null });
          if (result.error) return setError(result.error);
          toast("Triaged.");
          onDone();
          router.refresh();
        });
      }}
    >
      <Field label="Type" value={type} onChange={setType} options={types.map((item) => [item.id, item.name])} empty="Choose a type" />
      <Field label="Priority" value={priority} onChange={(value) => setPriority(value as TriagePriority)} options={TRIAGE_PRIORITIES.map((value) => [value, priorityLabel(value)])} empty="Choose a priority" />
      <Field label="Severity" value={severity} onChange={(value) => setSeverity(value as TicketSeverity)} options={SEVERITIES.map((value) => [value, SEVERITY_LABELS[value]])} empty="Choose a severity" />
      <Field label="Domain" value={domain} onChange={(value) => setDomain(value as TicketDomain)} options={DOMAINS.map((value) => [value, DOMAIN_LABELS[value]])} empty="None" />
      {error ? <p role="alert" className="m-0 text-xs font-medium text-zk-bad-fg">{error}</p> : null}
      <div className="flex items-center gap-2 pt-1">
        <Button type="submit" disabled={pending} className="h-8 text-[13px]">{pending ? "Saving…" : "Save triage"}</Button>
        {triage.pending ? null : <Button type="button" variant="ghost" onClick={onDone} className="h-8 text-[13px]">Cancel</Button>}
      </div>
    </form>
  );
}

function Field({ label, value, onChange, options, empty }: { label: string; value: string; onChange: (value: string) => void; options: [string, string][]; empty: string }) {
  const id = useId();
  return (
    <div className="flex items-center gap-3">
      <label htmlFor={id} className="w-16 shrink-0 text-xs text-zk-muted">{label}</label>
      <Select id={id} value={value} onChange={(event) => onChange(event.target.value)} className="!h-8 min-w-0 flex-1 text-[13px]">
        <option value="">{empty}</option>
        {options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
      </Select>
    </div>
  );
}

/** Whether it was reproduced (the latest try), every result before it, and a form to add one with a comment. */
function Reproductions({ bugId, triage, canReproduce }: { bugId: string; triage: TriageCardView; canReproduce: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [result, setResult] = useState<ReproductionResult | null>(null);
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const bodyId = useId();
  const choose = (value: ReproductionResult | null) => {
    // The comment it starts as goes when you choose another; your own words stay.
    if (!body.trim() || (result && body === STARTING_COMMENT[result])) setBody((value && STARTING_COMMENT[value]) ?? "");
    setError(null);
    setResult(value);
  };

  return (
    <div className="flex flex-col gap-2 border-t border-zk-divider pt-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="m-0 text-xs font-semibold text-zk-text">Reproduction</h3>
        {triage.reproduction
          ? <TriagePill tone={RESULT_TONE[triage.reproduction]}>{REPRODUCTION_LABELS[triage.reproduction]}</TriagePill>
          : <span className="text-xs text-zk-muted">Not tried yet</span>}
      </div>
      {triage.reproductions.length ? (
        <ol aria-label="Reproduction history" className="m-0 flex max-h-56 list-none flex-col gap-2 overflow-y-auto p-0">
          {triage.reproductions.map((entry) => (
            <li key={entry.id} className="flex flex-col gap-0.5 text-xs">
              <span className="text-zk-text">
                <span className="font-semibold">{REPRODUCTION_LABELS[entry.result]}</span> by {who(entry.user, entry.agent)}, <LocalTime date={entry.createdAt} className="text-zk-muted" />
              </span>
              {entry.comment ? (
                <a href={`#comment-${entry.comment.id}`} className="line-clamp-2 break-words text-zk-text2 hover:underline">{entry.comment.summary ?? entry.comment.body}</a>
              ) : null}
            </li>
          ))}
        </ol>
      ) : null}
      {canReproduce ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!result) return;
            if (!body.trim()) return setError(result === "not_relevant" ? "Say why there is nothing to reproduce." : "Say what you did and what you saw.");
            setError(null);
            startTransition(async () => {
              const form = new FormData();
              form.set("body", body);
              const saved = await recordReproductionAction(bugId, result, form);
              if (saved.error) return setError(saved.error);
              toast(`Recorded as ${REPRODUCTION_LABELS[result].toLowerCase()}.`);
              setResult(null);
              setBody("");
              router.refresh();
            });
          }}
        >
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Could you reproduce it?">
            {REPRODUCTION_RESULTS.map((value) => (
              <Button key={value} type="button" variant="secondary" aria-pressed={result === value} onClick={() => choose(result === value ? null : value)}
                className={`h-8 flex-auto !px-2 text-xs ${result === value ? "!border-zk-text" : ""}`}>
                {REPRODUCTION_LABELS[value]}
              </Button>
            ))}
          </div>
          {result ? (
            <>
              <label htmlFor={bodyId} className="text-xs text-zk-muted">{result === "not_relevant" ? "Why there is nothing to reproduce." : "What you did and saw."} This is posted as a comment.</label>
              <Textarea id={bodyId} value={body} onChange={(event) => setBody(event.target.value)} rows={3} className="text-[13px]" />
              <Button type="submit" disabled={pending} className="h-8 self-start text-[13px]">{pending ? "Posting…" : "Post result"}</Button>
            </>
          ) : null}
          {error ? <p role="alert" className="m-0 text-xs font-medium text-zk-bad-fg">{error}</p> : null}
        </form>
      ) : null}
    </div>
  );
}
