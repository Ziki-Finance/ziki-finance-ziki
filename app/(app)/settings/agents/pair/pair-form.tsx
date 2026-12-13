"use client";

import { startTransition, useActionState, useState } from "react";
import Link from "next/link";
import { pairAgentAction, type PairingActionResult } from "../actions";
import { ConnectionPicker, type PairRequest } from "../connect/connection-picker";
import type { ConnectionOptions } from "@/lib/agents/connection-options";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { agentsLabelClass, agentsMutedClass, agentsPrimaryBtn, formatPairingCode, isValidPairingCode } from "../agents-ui";

export function PairForm({ initialCode, pending, unknownCode, options }: {
  initialCode: string;
  pending: (Omit<PairRequest, "code"> & { model: string | null; level: string | null }) | null;
  unknownCode: boolean;
  options: ConnectionOptions;
}) {
  const [code, setCode] = useState(() => formatPairingCode(initialCode));
  const [result, action, pendingAction] = useActionState<PairingActionResult | undefined, FormData>(pairAgentAction, undefined);
  const [typed, setTyped] = useState<PairRequest | null>(null);
  if (result?.ok && result.step !== "confirm") return <div role="status" className="space-y-4 text-center">
    <strong className="block text-lg">{result.step === "denied" ? "Request denied" : result.name + " connected"}</strong>
    <Link href="/agents/mine" className="text-zk-accent">View your agents</Link>
  </div>;
  const request = result?.ok ? result : typed ?? (pending && { ...pending, code });
  const error = result && !result.ok ? result.error : unknownCode && !result ? "That code is unavailable. Ask for a new one." : null;
  if (request) {
    const submit = (data: FormData) => {
      setTyped(request);
      startTransition(() => action(data));
    };
    return <ConnectionPicker options={options} request={request} error={error} pending={pendingAction} submit={submit}
      cancel={() => {
        const data = new FormData();
        data.set("code", request.code); data.set("intent", "deny");
        submit(data);
      }} />;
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
    </form>
  );
}
