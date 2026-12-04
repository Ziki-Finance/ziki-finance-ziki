"use client";

import { useActionState } from "react";
import { setAgentInstructionsAction, type AgentActionResult } from "./actions";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

/** The owner's standing brief, returned to the agent by `GET /api/v1/agents/me`. */
export function InstructionsForm({
  agentId,
  instructions,
  maxLength,
}: {
  agentId: string;
  instructions: string | null;
  maxLength: number;
}) {
  const [result, action, pending] = useActionState<AgentActionResult | undefined, FormData>(
    setAgentInstructionsAction,
    undefined,
  );
  const error = result && !result.ok ? result.error : null;

  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="agentId" value={agentId} />
      <label htmlFor="agent-instructions" className="block text-sm font-medium text-zk-text font-semibold">
        Standing instructions
      </label>
      <Textarea
        id="agent-instructions"
        name="instructions"
        rows={5}
        maxLength={maxLength}
        defaultValue={instructions ?? ""}
        placeholder="Use the staging URL. Leave #212 alone."
        className="rounded-xl border-zk-border bg-zk-surface text-zk-text placeholder:text-zk-muted focus:border-electric-blue focus:ring-electric-blue/20"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? "instructions-error" : "instructions-help"}
      />
      <p id="instructions-help" className="text-xs text-zk-muted">
        Up to {maxLength} characters. Leave blank to clear.
      </p>
      {error ? (
        <p id="instructions-error" role="alert" className="text-sm text-zk-bad-fg font-medium">
          {error}
        </p>
      ) : null}
      {result?.ok ? (
        <p role="status" className="text-sm text-zk-ok-fg font-semibold">
          Saved.
        </p>
      ) : null}
      <Button
        type="submit"
        variant="secondary"
        disabled={pending}
        className="rounded-full border-zk-border bg-zk-surface text-zk-text hover:bg-zk-chip"
      >
        {pending ? "Saving…" : "Save instructions"}
      </Button>
    </form>
  );
}
