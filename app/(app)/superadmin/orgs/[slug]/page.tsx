import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSuperAdmin } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { PLAN_LABELS, monthlyPriceUsd, organisationPlan } from "@/lib/plans";
import { activeIn } from "@/lib/agents/active-in";

export const metadata: Metadata = { title: "Organisation · Super admin" };

type Params = Promise<{ slug: string }>;

export default async function SuperadminOrgPage({ params }: { params: Params }) {
  await requireSuperAdmin();
  const { slug } = await params;

  const organisation = await prisma.organisation.findUnique({
    where: { slug },
    select: { id: true, slug: true, name: true, archivedAt: true, createdAt: true },
  });
  if (!organisation) notFound();

  const [memberCount, projectCount, agents, plan] = await Promise.all([
    prisma.membership.count({ where: { organisationId: organisation.id } }),
    prisma.project.count({ where: { organisationId: organisation.id } }),
    prisma.agent.findMany({
      where: { ...activeIn(organisation.id) },
      select: { id: true },
    }),
    organisationPlan(prisma, organisation.id),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm text-zk-muted">
          <Link href="/superadmin/orgs" className="hover:underline">Organisations</Link> / {organisation.name}
        </p>
        <h1 className="mt-1 text-xl font-semibold text-zk-text sm:text-2xl">
          {organisation.name}
          {organisation.archivedAt ? <span className="ml-2 align-middle text-sm font-normal text-zk-muted">(archived)</span> : null}
        </h1>
        <p className="mt-1 text-sm text-zk-text2"><code>{organisation.slug}</code></p>
      </div>

      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          { label: "Users", value: memberCount },
          { label: "Agents", value: agents.length },
          { label: "Projects", value: projectCount },
        ].map((stat) => (
          <div key={stat.label} className="rounded-xl border border-zk-border bg-zk-surface px-4 py-3">
            <dt className="text-sm text-zk-muted">{stat.label}</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums text-zk-text">{stat.value}</dd>
          </div>
        ))}
      </dl>

      <section className="rounded-xl border border-zk-border bg-zk-surface p-5">
        <h2 className="text-base font-semibold text-zk-text">Plan</h2>
        <p className="mt-1 text-sm text-zk-text2">
          {PLAN_LABELS[plan.name]}
          {plan.paid ? ` · $${monthlyPriceUsd(plan.members)} a month` : ""}
          {plan.subscription ? ` · Stripe status ${plan.subscription.status}${plan.subscription.cancelAtPeriodEnd ? ", ending" : ""}` : ""}
        </p>
      </section>
    </div>
  );
}
