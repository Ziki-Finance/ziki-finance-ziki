"use client";

import { useActionState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  saveLlmAllowancesAction,
  saveLlmRateAction,
  type LlmBudgetActionResult,
} from "@/app/(app)/superadmin/llm/actions";

function Messages({ state }: { state: LlmBudgetActionResult }) {
  return (
    <>
      {state.error ? (
        <p className="rounded-lg border border-zk-bad-bd bg-zk-bad-bg px-3 py-2 text-sm text-zk-bad-fg" role="alert">{state.error}</p>
      ) : null}
      {state.message ? (
        <p className="rounded-lg border border-zk-ok-fg bg-zk-ok-bg px-3 py-2 text-sm text-zk-ok-fg" role="status">{state.message}</p>
      ) : null}
    </>
  );
}

/** #llm-budget: the daily allowance of a free and of a paying organisation, in dollars. */
export function LlmAllowancesForm({ freeUsd, paidUsd }: { freeUsd: string; paidUsd: string }) {
  const [state, action, pending] = useActionState<LlmBudgetActionResult, FormData>(saveLlmAllowancesAction, {});
  return (
    <form action={action} className="space-y-3">
      <Messages state={state} />
      <div className="flex flex-wrap gap-4">
        <div>
          <label htmlFor="llm-free-daily" className="block text-sm font-medium text-zk-text">Free organisation ($ a day)</label>
          <Input id="llm-free-daily" name="freeDailyUsd" inputMode="decimal" defaultValue={freeUsd} required className="mt-1 w-40" />
        </div>
        <div>
          <label htmlFor="llm-paid-daily" className="block text-sm font-medium text-zk-text">Paying organisation ($ a day)</label>
          <Input id="llm-paid-daily" name="paidDailyUsd" inputMode="decimal" defaultValue={paidUsd} required className="mt-1 w-40" />
        </div>
      </div>
      <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save allowances"}</Button>
    </form>
  );
}

/** #llm-budget: one model's price, in dollars per million tokens. */
export function LlmRateForm({ model, inputUsd, outputUsd }: { model?: string; inputUsd?: string; outputUsd?: string }) {
  const [state, action, pending] = useActionState<LlmBudgetActionResult, FormData>(saveLlmRateAction, {});
  const fieldId = `llm-rate-${(model ?? "new").replace(/[^a-z0-9-]/gi, "-")}`;
  return (
    <form action={action} className="space-y-3">
      <Messages state={state} />
      <div className="flex flex-wrap items-end gap-4">
        {model ? (
          <div>
            <input type="hidden" name="model" value={model} />
            <p className="m-0 text-sm font-medium text-zk-text">Model</p>
            <p className="m-0 mt-1 font-mono text-sm text-zk-text2">{model}</p>
          </div>
        ) : (
          <div>
            <label htmlFor="llm-new-model" className="block text-sm font-medium text-zk-text">Model</label>
            <Input id="llm-new-model" name="model" placeholder="claude-sonnet-5-5" required className="mt-1 w-56" />
          </div>
        )}
        <div>
          <label htmlFor={`${fieldId}-input`} className="block text-sm font-medium text-zk-text">Input ($ per million tokens)</label>
          <Input id={`${fieldId}-input`} name="inputUsdPerMillion" inputMode="decimal" defaultValue={inputUsd} required className="mt-1 w-36" />
        </div>
        <div>
          <label htmlFor={`${fieldId}-output`} className="block text-sm font-medium text-zk-text">Output ($ per million tokens)</label>
          <Input id={`${fieldId}-output`} name="outputUsdPerMillion" inputMode="decimal" defaultValue={outputUsd} required className="mt-1 w-36" />
        </div>
        <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Saving…" : model ? "Save price" : "Add model"}</Button>
      </div>
    </form>
  );
}
