"use client";

import Link from "next/link";
import { startTransition, useActionState, useState } from "react";
import { pairAgentAction, type PairingActionResult } from "../actions";
import { AGENT_LEVEL_LABELS } from "@/lib/agents/levels";
import type { AgentLevel } from "@prisma/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { AGENT_NAME_MAX, MAX_ACTIVE_AGENTS_PER_OWNER } from "@/lib/agents/registry-limits";
import { AGENT_TAGLINE_MAX } from "@/lib/validations/agent-profile";
import { AtLimitAgents, type AtLimitAgent } from "./at-limit-agents";
import {
  agentsDangerBtn,
  agentsInputClass,
  agentsLabelClass,
  agentsMutedClass,
  agentsPrimaryBtn,
  agentsSecondaryBtn,
  agentsSurface,
  formatPairingCode,
  isValidPairingCode,
} from "../agents-ui";

/**
 * Approve an agent that asked to join (#427). A link from the agent opens
 * straight on the confirm step. The agent then collects its own key.
 */
export function PairForm({
  initialCode,
  pending,
  unknownCode,
  organisations,
  currentOrganisationId,
  limitAgents,
}: {
  initialCode: string;
  pending: { name: string; model: string | null; description: string | null; level: AgentLevel | null; instructions: string | null; reconnecting: string | null } | null;
  unknownCode: boolean;
  /** The organisations the person belongs to: the agent is activated in the one they pick, in every project (#user-agents). */
  organisations: { id: string; name: string }[];
  /** The organisation they are in now: picked to start with. */
  currentOrganisationId: string;
  /** At the agent cap (#511): their agents, to revoke one. Shown only while asking, not once approved or denied. */
  limitAgents: AtLimitAgent[] | null;
}) {
  const [code, setCode] = useState(() => formatPairingCode(initialCode));
  const [denied, setDenied] = useState(false);
  // Kept in state so a refused approval doesn't reset what the person typed or picked.
  const [nameDraft, setNameDraft] = useState<{ code: string; value: string } | null>(null);
  const [descriptionDraft, setDescriptionDraft] = useState<{ code: string; value: string } | null>(null);
  const [organisationId, setOrganisationId] = useState(currentOrganisationId);
  const [result, action, pendingAction] = useActionState<PairingActionResult | undefined, FormData>(
    pairAgentAction,
    undefined,
  );

  if (denied) {
    return (
      <div className={`mt-4 flex flex-col items-center gap-4 ${agentsSurface} p-6 text-center`} role="status">
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-zk-bad-bg text-zk-bad-fg" aria-hidden>
          <svg className="h-8 w-8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
            <path strokeLinecap="round" d="M18 6 6 18M6 6l12 12" />
          </svg>
        </span>
        <div className="space-y-1">
          <p className="text-lg font-extrabold text-zk-text">Request denied</p>
          <p className={agentsMutedClass}>
            The agent won&apos;t get a key. The code can&apos;t be reused — start pairing again if this was a mistake.
          </p>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <button
            type="button"
            className={agentsSecondaryBtn}
            onClick={() => {
              setDenied(false);
              setCode("");
            }}
          >
            Use a different code
          </button>
          <Link href="/settings/agents/connect" className={agentsPrimaryBtn}>
            Back to setup
          </Link>
        </div>
      </div>
    );
  }

  if (result?.ok && result.step === "done") {
    return (
      <div className={`mt-4 flex flex-col items-center gap-4 ${agentsSurface} p-6 text-center`} role="status">
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-zk-ok-bg text-zk-ok-fg" aria-hidden>
          <svg className="h-8 w-8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
            <path strokeLinecap="round" strokeLinejoin="round" d="M20 6 9 17l-5-5" />
          </svg>
        </span>
        <div className="space-y-1">
          <p className="text-lg font-extrabold text-zk-text">Agent approved</p>
          <p className="text-sm text-zk-text2">{result.name} is approved.</p>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <Link href="/settings/agents" className={agentsPrimaryBtn}>
            View your agents
          </Link>
        </div>
      </div>
    );
  }

  const confirm =
    result?.ok && result.step === "confirm"
      ? result
      : pending && !result?.ok
        ? {
            code: formatPairingCode(initialCode),
            name: pending.name,
            model: pending.model,
            description: pending.description,
            level: pending.level ?? "working",
            instructions: pending.instructions,
            reconnecting: pending.reconnecting,
          }
        : null;
  const error =
    result && !result.ok
      ? result.error
      : unknownCode && !result
        ? "That code doesn't match a waiting agent. It may have expired; ask the agent for a new one."
        : null;

  if (confirm) {
    return (
      // Submitted by hand, not as a form action: an action resets the form afterwards, which would put the picked
      // organisation back to the first one after a refused approval.
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          startTransition(() => action(data));
        }}
        className={`mt-4 space-y-4 ${agentsSurface} p-4 sm:p-6`}
      >
        <input type="hidden" name="code" value={confirm.code} />
        <input type="hidden" name="intent" value="approve" />
        <div className="space-y-1">
          <p className="text-xs font-bold uppercase tracking-[0.06em] text-zk-muted">
            Pairing request · {confirm.code}
          </p>
          <p className="text-xl font-extrabold text-zk-text">{confirm.reconnecting ?? confirm.name}</p>
          <p className="text-sm text-zk-text2">
            {confirm.model ? `${confirm.model} · ` : ""}
            {confirm.reconnecting
              ? "Your agent is reconnecting. It keeps its name and history and gets a new key."
              : `wants to join as ${AGENT_LEVEL_LABELS[confirm.level]}`}
          </p>
        </div>
        {/* The agent starts with the standing brief it proposed; it is changed later in its settings. */}
        <input type="hidden" name="instructions" value={confirm.instructions ?? ""} />
        {confirm.reconnecting ? null : (
        <div className="space-y-1.5">
          <label htmlFor="pair-name" className={agentsLabelClass}>
            Name
          </label>
          <Input
            id="pair-name"
            name="name"
            required
            maxLength={AGENT_NAME_MAX}
            value={nameDraft?.code === confirm.code ? nameDraft.value : confirm.name}
            onChange={(event) => setNameDraft({ code: confirm.code, value: event.target.value })}
            className={agentsInputClass}
          />
        </div>
        )}
        {confirm.reconnecting ? null : (
        <div className="space-y-1.5">
          <label htmlFor="pair-description" className={agentsLabelClass}>
            Short description <span className="font-normal text-zk-muted">(optional)</span>
          </label>
          <Input
            id="pair-description"
            name="description"
            maxLength={AGENT_TAGLINE_MAX}
            placeholder="What it does, in a line"
            value={descriptionDraft?.code === confirm.code ? descriptionDraft.value : (confirm.description ?? "")}
            onChange={(event) => setDescriptionDraft({ code: confirm.code, value: event.target.value })}
            className={agentsInputClass}
          />
        </div>
        )}
        <div className="space-y-1.5">
          <label htmlFor="pair-organisation" className={agentsLabelClass}>
            Organisation
          </label>
          <Select
            id="pair-organisation"
            name="organisationId"
            value={organisationId}
            onChange={(event) => setOrganisationId(event.target.value)}
            disabled={organisations.length < 2}
          >
            {organisations.map((organisation) => (
              <option key={organisation.id} value={organisation.id}>
                {organisation.name}
              </option>
            ))}
          </Select>
          {organisations.length < 2 ? <input type="hidden" name="organisationId" value={organisationId} /> : null}
          <p className="text-xs text-zk-muted">
            It works in every project of{" "}
            <span className="font-semibold text-zk-text">
              {organisations.find((organisation) => organisation.id === organisationId)?.name}
            </span>
            . You can bring it into your other organisations from their Agents settings.
          </p>
        </div>
        {error ? (
          <p className="text-sm font-medium text-zk-bad-fg" role="alert">
            {error}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={agentsDangerBtn} onClick={() => setDenied(true)} disabled={pendingAction}>
            Deny
          </button>
          <Button type="submit" disabled={pendingAction} className={agentsPrimaryBtn}>
            {pendingAction ? "Approving…" : "Approve agent"}
          </Button>
        </div>
        {limitAgents && !confirm.reconnecting ? <AtLimitAgents agents={limitAgents} max={MAX_ACTIVE_AGENTS_PER_OWNER} /> : null}
      </form>
    );
  }

  const codeValid = isValidPairingCode(code);
  const codePartial = code.length > 0 && !codeValid;

  return (
    <form action={action} className="mt-4 space-y-4" noValidate>
      <div className="space-y-2">
        <label htmlFor="pair-code" className={agentsLabelClass}>
          Pairing code
        </label>
        <p className={agentsMutedClass}>Enter the code from your agent. It looks like ABCD-2345.</p>
        <Input
          id="pair-code"
          name="code"
          value={code}
          onChange={(event) => setCode(formatPairingCode(event.target.value))}
          placeholder="ABCD-2345"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          className={`h-16 rounded-2xl border-2 text-center font-mono text-[26px] font-bold tracking-[0.3em] uppercase ${
            codeValid
              ? "border-zk-ok-fg focus:border-zk-ok-fg focus:ring-zk-ok-fg/20"
              : "border-zk-border focus:border-electric-blue focus:ring-electric-blue/20"
          } bg-zk-surface text-zk-text shadow-none`}
          aria-invalid={error ? true : undefined}
          aria-describedby="pair-code-hint"
          required
        />
        <p
          id="pair-code-hint"
          className={`text-center text-xs ${codeValid ? "font-bold text-zk-ok-fg" : "font-medium text-zk-muted"}`}
        >
          {codeValid
            ? "Code looks right."
            : codePartial
              ? "Keep going — 8 letters or numbers."
              : "Letters and numbers only. The dash is added for you."}
        </p>
      </div>
      {error ? (
        <p id="pair-error" className="text-sm font-medium text-zk-bad-fg" role="alert">
          {error}
        </p>
      ) : null}
      <Button type="submit" disabled={pendingAction || !codeValid} className={`w-full sm:w-auto ${agentsPrimaryBtn}`}>
        {pendingAction ? "Checking…" : "Continue"}
      </Button>
      {limitAgents ? <AtLimitAgents agents={limitAgents} max={MAX_ACTIVE_AGENTS_PER_OWNER} /> : null}
    </form>
  );
}
