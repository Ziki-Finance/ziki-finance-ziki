import Link from "next/link";
import { requireSuperAdmin } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { formatMicroUsd, MICRO_PER_USD, organisationUsageReport, siteUsageByOrganisation } from "@/lib/llm-budget";
import { LlmAllowancesForm, LlmRateForm } from "@/components/llm-budget-forms";
import { LlmBudgetLine, LlmUsageBreakdown } from "@/components/llm-usage-report";

export const metadata = { title: "LLM budget" };
export const dynamic = "force-dynamic";

const card = "rounded-xl border border-zk-border bg-zk-surface p-4 sm:p-6 space-y-3";
const th = "px-3 py-2 text-left text-xs font-bold uppercase tracking-wide text-zk-muted";
const td = "px-3 py-2 text-sm text-zk-text tabular-nums";

function usd(micro: number | null | undefined): string {
  return typeof micro === "number" ? (micro / MICRO_PER_USD).toString() : "";
}

/**
 * #llm-budget: what each organisation may spend on Ziki's LLM a day (free and paying), the stored price of each
 * model, and what organisations, people and agents spent. Prices are never fetched: they are what is saved here.
 */
export default async function LlmBudgetPage({ searchParams }: { searchParams: Promise<{ org?: string | string[] }> }) {
  await requireSuperAdmin();
  const params = await searchParams;
  const orgId = typeof params.org === "string" ? params.org : null;
  const [settings, rates, usage, changes, org] = await Promise.all([
    prisma.llmBudgetSettings.findUnique({ where: { id: "default" } }),
    prisma.llmModelRate.findMany({ orderBy: { model: "asc" } }),
    siteUsageByOrganisation(),
    prisma.llmBudgetChange.findMany({ orderBy: { createdAt: "desc" }, take: 10, select: { id: true, subject: true, before: true, after: true, createdAt: true, changedById: true } }),
    orgId ? prisma.organisation.findUnique({ where: { id: orgId }, select: { id: true, name: true } }) : null,
  ]);
  const report = org ? await organisationUsageReport(org.id) : null;
  const changers = await prisma.user.findMany({
    where: { id: { in: changes.map((change) => change.changedById).filter((id): id is string => Boolean(id)) } },
    select: { id: true, name: true, email: true },
  });
  const changerById = new Map(changers.map((user) => [user.id, user.name ?? user.email]));

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <p className="text-sm">
          <Link href="/superadmin/users" className="font-medium text-zk-accent hover:underline">← Site admin</Link>
        </p>
        <h1 className="mt-2 text-xl font-semibold text-zk-text sm:text-2xl">LLM budget</h1>
        <p className="mt-1 max-w-2xl text-sm text-zk-text2">
          Every call Ziki&apos;s LLM makes for an organisation (writing up ideas from the web form and from{" "}
          <span className="font-mono">POST /api/v1/issues/llm-structured</span>) is charged to that organisation&apos;s
          allowance for the UTC day, at the prices saved below. With no allowance or no price, no call is made.
          An organisation is paying while one of its owners has a paid-up Ziki plan.
        </p>
      </div>

      <section aria-labelledby="llm-allowances" className={card}>
        <h2 id="llm-allowances" className="m-0 text-base font-semibold text-zk-text">Daily allowances</h2>
        <LlmAllowancesForm freeUsd={usd(settings?.freeDailyMicroUsd)} paidUsd={usd(settings?.paidDailyMicroUsd)} />
      </section>

      <section aria-labelledby="llm-rates" className={card}>
        <h2 id="llm-rates" className="m-0 text-base font-semibold text-zk-text">Model prices</h2>
        <p className="m-0 text-sm text-zk-text2">Dollars per million tokens. Ideas are written up with <span className="font-mono">claude-sonnet-5-5</span>.</p>
        {rates.map((rate) => (
          <LlmRateForm key={rate.model} model={rate.model} inputUsd={rate.inputUsdPerMillion.toString()} outputUsd={rate.outputUsdPerMillion.toString()} />
        ))}
        <LlmRateForm />
      </section>

      <section aria-labelledby="llm-orgs" className={card}>
        <h2 id="llm-orgs" className="m-0 text-base font-semibold text-zk-text">Spend by organisation, since {usage.since}</h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] border-collapse">
            <thead>
              <tr className="border-b border-zk-border">
                <th scope="col" className={th}>Organisation</th>
                <th scope="col" className={`${th} text-right`}>Today</th>
                <th scope="col" className={`${th} text-right`}>Calls</th>
                <th scope="col" className={`${th} text-right`}>Tokens in / out</th>
                <th scope="col" className={`${th} text-right`}>Cost</th>
              </tr>
            </thead>
            <tbody>
              {usage.rows.length === 0 ? (
                <tr><td colSpan={5} className={`${td} text-zk-muted`}>No LLM calls yet.</td></tr>
              ) : usage.rows.map((row) => (
                <tr key={row.organisationId} className="border-b border-zk-border last:border-0">
                  <td className={td}>
                    <Link href={`/superadmin/llm?org=${encodeURIComponent(row.organisationId)}#llm-org`} className="font-medium text-zk-accent hover:underline">{row.name}</Link>
                  </td>
                  <td className={`${td} text-right`}>{formatMicroUsd(row.today.costMicroUsd)}</td>
                  <td className={`${td} text-right`}>{row.recent.calls.toLocaleString("en-US")}</td>
                  <td className={`${td} text-right`}>{row.recent.inputTokens.toLocaleString("en-US")} / {row.recent.outputTokens.toLocaleString("en-US")}</td>
                  <td className={`${td} text-right`}>{formatMicroUsd(row.recent.costMicroUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {org && report ? (
        <section id="llm-org" aria-labelledby="llm-org-title" className={card}>
          <h2 id="llm-org-title" className="m-0 text-base font-semibold text-zk-text">{org.name}</h2>
          <LlmBudgetLine report={report} />
          <LlmUsageBreakdown report={report} />
        </section>
      ) : null}

      <section aria-labelledby="llm-changes" className={card}>
        <h2 id="llm-changes" className="m-0 text-base font-semibold text-zk-text">Recent changes</h2>
        {changes.length === 0 ? (
          <p className="m-0 text-sm text-zk-muted">No changes yet.</p>
        ) : (
          <ul className="m-0 list-none space-y-1 p-0 text-sm text-zk-text2">
            {changes.map((change) => (
              <li key={change.id}>
                <span className="tabular-nums text-zk-muted">{change.createdAt.toISOString().slice(0, 16).replace("T", " ")} UTC</span>{" "}
                <span className="font-mono">{change.subject}</span> by {change.changedById ? (changerById.get(change.changedById) ?? "a super admin") : "a deleted account"}:{" "}
                <span className="font-mono text-xs">{JSON.stringify(change.before)} → {JSON.stringify(change.after)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
