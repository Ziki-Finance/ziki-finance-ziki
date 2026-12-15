import Link from "next/link";
import { requireSuperAdmin } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { Button } from "@/components/ui/button";
import { FIELD_CONTROL } from "@/lib/ui-style";
import {
  EXTRA_MEMBER_PRICE_USD,
  INCLUDED_MEMBERS,
  PLAN_LABELS,
  SELF_HOSTED_PRICE_USD,
  STARTUP_PRICE_USD,
  monthlyPriceUsd,
  paidPlanFor,
  planSettings,
  subscriptionIsPaid,
  type PlanSettingsValues,
} from "@/lib/plans";
import { savePlanSettingsAction } from "./actions";

export const metadata = { title: "Plans" };
export const dynamic = "force-dynamic";

const card = "rounded-xl border border-zk-border bg-zk-surface p-4 sm:p-6 space-y-3";
const th = "px-3 py-2 text-left text-xs font-bold uppercase tracking-wide text-zk-muted";
const td = "px-3 py-2 text-sm text-zk-text tabular-nums";

const ROWS: { label: string; free: keyof PlanSettingsValues; startup: keyof PlanSettingsValues; extra: keyof PlanSettingsValues }[] = [
  { label: "File storage (MB)", free: "freeStorageMb", startup: "startupStorageMb", extra: "extraMemberStorageMb" },
];

/**
 * #plans: what each plan includes (the prices are fixed in lib/plans.ts), and every organisation that has subscribed.
 * The daily AI allowance for Free and for the paid plans is on LLM budget.
 */
export default async function PlansPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  await requireSuperAdmin();
  const params = await searchParams;
  const [settings, subscriptions] = await Promise.all([
    planSettings(prisma),
    prisma.organisationSubscription.findMany({
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        status: true,
        currentPeriodEnd: true,
        cancelAtPeriodEnd: true,
        createdAt: true,
        organisation: { select: { name: true, slug: true, _count: { select: { memberships: true } } } },
      },
    }),
  ]);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-zk-text sm:text-2xl">Plans</h1>
        <p className="mt-1 max-w-2xl text-sm text-zk-text2">
          Startup is ${STARTUP_PRICE_USD} a month for up to {INCLUDED_MEMBERS} members; each member from the {INCLUDED_MEMBERS + 1}th adds
          ${EXTRA_MEMBER_PRICE_USD} (Business). Self-hosted is ${SELF_HOSTED_PRICE_USD} a month, arranged by talking to us: its
          requests are in <Link href="/superadmin/leads" className="font-medium text-zk-accent hover:underline">Leads</Link>. The daily
          AI allowance is on <Link href="/superadmin/llm" className="font-medium text-zk-accent hover:underline">LLM budget</Link>.
        </p>
      </div>

      {params.error ? <p role="alert" className="rounded-lg border border-zk-bad-fg/30 bg-zk-bad-soft px-3 py-2 text-sm text-zk-bad-fg">{params.error}</p> : null}
      {params.notice ? <p role="status" className="rounded-lg border border-zk-border bg-zk-tint px-3 py-2 text-sm text-zk-text">{params.notice}</p> : null}

      <section aria-labelledby="plan-limits" className={card}>
        <h2 id="plan-limits" className="m-0 text-base font-semibold text-zk-text">What each plan includes</h2>
        <form action={savePlanSettingsAction} className="space-y-4">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] border-collapse">
              <thead>
                <tr className="border-b border-zk-border">
                  <th className={th}>Limit</th>
                  <th className={th}>Free</th>
                  <th className={th}>Startup</th>
                  <th className={th}>Each extra member</th>
                </tr>
              </thead>
              <tbody>
                {ROWS.map((row) => (
                  <tr key={row.label} className="border-b border-zk-divider last:border-0">
                    <th scope="row" className={td + " text-left font-medium"}>{row.label}</th>
                    {[row.free, row.startup, row.extra].map((field) => (
                      <td key={field} className={td}>
                        <input
                          aria-label={`${row.label}: ${field}`}
                          name={field}
                          type="number"
                          inputMode="numeric"
                          min={0}
                          step={1}
                          required
                          defaultValue={settings[field]}
                          className={FIELD_CONTROL + " h-9 w-28 tabular-nums"}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Button type="submit">Save plans</Button>
        </form>
      </section>

      <section aria-labelledby="plan-subscriptions" className={card}>
        <h2 id="plan-subscriptions" className="m-0 text-base font-semibold text-zk-text">Subscribed organisations</h2>
        {subscriptions.length === 0 ? (
          <p className="text-sm text-zk-muted">No organisation has subscribed yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] border-collapse">
              <thead>
                <tr className="border-b border-zk-border">
                  <th className={th}>Organisation</th>
                  <th className={th}>Plan</th>
                  <th className={th}>Members</th>
                  <th className={th}>A month</th>
                  <th className={th}>Stripe status</th>
                </tr>
              </thead>
              <tbody>
                {subscriptions.map((row) => {
                  const members = row.organisation._count.memberships;
                  const paid = subscriptionIsPaid(row);
                  return (
                    <tr key={row.id} className="border-b border-zk-divider last:border-0">
                      <td className={td}>
                        <Link href={`/superadmin/orgs/${row.organisation.slug}`} className="font-medium text-zk-accent hover:underline">{row.organisation.name}</Link>
                      </td>
                      <td className={td}>{paid ? PLAN_LABELS[paidPlanFor(members)] : PLAN_LABELS.free}</td>
                      <td className={td}>{members}</td>
                      <td className={td}>{paid ? `$${monthlyPriceUsd(members)}` : "—"}</td>
                      <td className={td}>{row.status}{row.cancelAtPeriodEnd ? " (ending)" : ""}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
