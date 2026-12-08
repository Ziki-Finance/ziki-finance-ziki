import Link from "next/link";
import { financeHref } from "@/lib/finance-paths";
import { SECONDARY_ACTION, SECTION_TITLE } from "@/lib/ui-style";
import { formatMicroUsd, type LlmUsageReport, type LlmUsageTotals } from "@/lib/llm-budget";

const th = "px-3 py-2 text-xs font-semibold text-zk-muted";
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
    <div className="overflow-x-auto rounded-panel border border-zk-border">
      <table className="w-full min-w-[480px] border-collapse">
        <caption className="px-3 py-3 text-left text-sm font-semibold text-zk-text">{caption}</caption>
        <thead>
          <tr className="border-y border-zk-border bg-zk-bg">
            <th scope="col" className={th + " text-left"}>Name</th>
            <th scope="col" className={`${th} text-right`}>Calls</th>
            <th scope="col" className={`${th} text-right`}>Input tokens</th>
            <th scope="col" className={`${th} text-right`}>Output tokens</th>
            <th scope="col" className={`${th} text-right`}>Cost</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className="border-b border-zk-border last:border-0">
              <td className={td + " break-words"}>{row.label}</td>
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
  const hasBreakdown = report.byPerson.length > 0 || report.byAgent.length > 0;

  return (
    <section aria-label="Usage activity" className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className={SECTION_TITLE}>Usage activity</h3>
        <p className="text-xs text-zk-muted">Since <time dateTime={report.since}>{report.since}</time> (UTC)</p>
      </div>
      {report.totalRecent.calls === 0 && !hasBreakdown ? (
        <p className="rounded-control border border-zk-border bg-zk-bg px-4 py-3 text-sm text-zk-text2">
          No completed LLM calls in this period.
        </p>
      ) : (
        <>
          <dl className="grid gap-3 rounded-control border border-zk-border bg-zk-bg p-4 sm:grid-cols-2">
            <Totals label="Today (UTC)" totals={report.totalToday} />
            <Totals label="Period total" totals={report.totalRecent} />
          </dl>
          {report.byPerson.length > 0 ? (
            <Table
              caption="Usage by person"
              rows={report.byPerson.map((row) => ({ ...row, key: row.userId, label: row.name ?? row.email ?? "Deleted account" }))}
            />
          ) : null}
          {report.byAgent.length > 0 ? (
            <Table
              caption="Usage by agent"
              rows={report.byAgent.map((row) => ({ ...row, key: row.agentId, label: row.name ?? "Removed agent" }))}
            />
          ) : null}
        </>
      )}
    </section>
  );
}

export function OrganisationLlmAllowance({ report }: { report: LlmUsageReport }) {
  const budget = report.today;
  const used = formatMicroUsd(budget.usedMicroUsd);
  const allowance = formatMicroUsd(budget.allowanceMicroUsd);
  const remaining = formatMicroUsd(budget.remainingMicroUsd);
  const percentage = budget.allowanceMicroUsd > 0
    ? Math.max(0, Math.min(100, (budget.usedMicroUsd / budget.allowanceMicroUsd) * 100))
    : 0;

  return (
    <section aria-label="Daily allowance" className="rounded-panel border border-zk-border bg-zk-tint p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className={SECTION_TITLE}>Daily allowance</h3>
          <p className="mt-0.5 text-xs text-zk-muted">
            {budget.plan === "paid" ? "Paid plan" : "Free plan"}{budget.configured ? " · Resets at midnight UTC" : ""}
          </p>
        </div>
        <Link href={financeHref("plan")} className={SECONDARY_ACTION}>View plans</Link>
      </div>
      {budget.configured ? (
        <div className="mt-5 space-y-2">
          <p className="flex flex-wrap items-baseline gap-x-2 text-sm text-zk-text2">
            <span className="text-3xl font-semibold tracking-tight text-zk-text tabular-nums">{remaining}</span>
            remaining today
          </p>
          {budget.allowanceMicroUsd > 0 ? (
            <div
              role="meter"
              aria-label="Daily LLM allowance used"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(percentage)}
              aria-valuetext={used + " used of " + allowance}
              className="h-2 overflow-hidden rounded-full bg-zk-border"
            >
              <div className="h-full rounded-full bg-zk-blue" style={{ width: percentage + "%" }} />
            </div>
          ) : null}
          <p className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-sm text-zk-text2 tabular-nums">
            <span>{used} used</span>
            <span>{allowance} daily limit</span>
          </p>
        </div>
      ) : (
        <p className="mt-4 text-sm text-zk-text2">This plan has no LLM allowance. Ziki saves ideas as entered.</p>
      )}
    </section>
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
