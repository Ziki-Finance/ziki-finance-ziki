import { formatMicroUsd, type LlmUsageReport, type LlmUsageTotals } from "@/lib/llm-budget";

const th = "px-3 py-2 text-left text-xs font-bold uppercase tracking-wide text-zk-muted";
const td = "px-3 py-2 text-sm text-zk-text tabular-nums";

function Totals({ label, totals }: { label: string; totals: LlmUsageTotals }) {
  return (
    <div>
      <dt className="text-xs text-zk-muted">{label}</dt>
      <dd className="m-0 text-sm font-semibold tabular-nums text-zk-text">
        {formatMicroUsd(totals.costMicroUsd)}{" "}
        <span className="font-normal text-zk-muted">
          · {totals.calls.toLocaleString("en-US")} {totals.calls === 1 ? "call" : "calls"} · {totals.inputTokens.toLocaleString("en-US")} in / {totals.outputTokens.toLocaleString("en-US")} out tokens
        </span>
      </dd>
    </div>
  );
}

function Table({ caption, rows }: { caption: string; rows: Array<LlmUsageTotals & { key: string; label: string }> }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[480px] border-collapse">
        <caption className="pb-1 text-left text-sm font-semibold text-zk-text">{caption}</caption>
        <thead>
          <tr className="border-b border-zk-border">
            <th scope="col" className={th}>Who</th>
            <th scope="col" className={`${th} text-right`}>Calls</th>
            <th scope="col" className={`${th} text-right`}>Input tokens</th>
            <th scope="col" className={`${th} text-right`}>Output tokens</th>
            <th scope="col" className={`${th} text-right`}>Cost</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr><td colSpan={5} className={`${td} text-zk-muted`}>None yet.</td></tr>
          ) : rows.map((row) => (
            <tr key={row.key} className="border-b border-zk-border last:border-0">
              <td className={td}>{row.label}</td>
              <td className={`${td} text-right`}>{row.calls.toLocaleString("en-US")}</td>
              <td className={`${td} text-right`}>{row.inputTokens.toLocaleString("en-US")}</td>
              <td className={`${td} text-right`}>{row.outputTokens.toLocaleString("en-US")}</td>
              <td className={`${td} text-right`}>{formatMicroUsd(row.costMicroUsd)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** #llm-budget: an organisation's LLM spend today and recently, by person and by agent. */
export function LlmUsageBreakdown({ report }: { report: LlmUsageReport }) {
  return (
    <div className="space-y-4">
      <dl className="grid gap-3 sm:grid-cols-2">
        <Totals label="Today (UTC)" totals={report.totalToday} />
        <Totals label={`Since ${report.since}`} totals={report.totalRecent} />
      </dl>
      <Table
        caption={`People, since ${report.since}`}
        rows={report.byPerson.map((row) => ({ ...row, key: row.userId, label: row.name ?? row.email ?? "Deleted account" }))}
      />
      <Table
        caption={`Agents, since ${report.since}`}
        rows={report.byAgent.map((row) => ({ ...row, key: row.agentId, label: row.name ?? "Removed agent" }))}
      />
    </div>
  );
}

/** The allowance line: plan, allowance, used and left today. */
export function LlmBudgetLine({ report }: { report: LlmUsageReport }) {
  const budget = report.today;
  if (!budget.configured) {
    return <p className="m-0 text-sm text-zk-text2">No LLM allowance is set for this organisation&apos;s plan, so Ziki&apos;s LLM isn&apos;t used.</p>;
  }
  return (
    <p className="m-0 text-sm text-zk-text2">
      <span className="font-semibold text-zk-text">{budget.plan === "paid" ? "Paid plan" : "Free plan"}</span>
      {": "}
      {formatMicroUsd(budget.allowanceMicroUsd)} a day. Used today ({budget.day}, UTC):{" "}
      <span className="font-semibold tabular-nums text-zk-text">{formatMicroUsd(budget.usedMicroUsd)}</span>, left:{" "}
      <span className="font-semibold tabular-nums text-zk-text">{formatMicroUsd(budget.remainingMicroUsd)}</span>.
    </p>
  );
}
