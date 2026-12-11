import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { optionalUser } from "@/lib/auth-helpers";
import { canContributeToProject } from "@/lib/project-permissions";
import { loadSharedPlan, planSharePath } from "@/lib/ticket-plan";
import { RichText } from "@/components/rich-text";
import { LocalTime } from "@/components/local-time";
import { ZikiMark } from "@/components/ziki-mark";
import { PlanSuggestionList, PlanDesigns, SharedPlanSuggestionForm } from "@/components/plan-share";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Plan", robots: { index: false, follow: false } };

/**
 * A plan's own page (#1713), at its unguessable link. Someone on the ticket always sees it; anyone else only once it is
 * made public, when they can suggest edits without joining the organisation. Edit suggestions are the plan's own, apart
 * from the ticket's, and never go through Ziki's LLM.
 */
export default async function SharedPlanPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const plan = await loadSharedPlan(token);
  if (!plan) notFound();
  const user = await optionalUser();
  const member = user ? await canContributeToProject(user, plan.ticket.projectId, plan.ticket.organisationId) : false;

  if (!plan.isPublic && !member) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-3 px-6 text-center">
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-zk-text text-zk-surface"><ZikiMark className="h-4 w-auto" /></span>
        <h1 className="m-0 text-xl font-bold text-zk-text">This plan is private</h1>
        <p className="m-0 text-[14px] text-zk-text2">Only the people on its ticket can open it, unless they make its link public.</p>
        {user ? null : (
          <Link href={`/login?callbackUrl=${encodeURIComponent(planSharePath(token))}`} className="mt-2 inline-flex h-9 items-center rounded-full bg-zk-text px-4 text-[13px] font-semibold text-zk-surface">
            Sign in
          </Link>
        )}
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-3xl px-5 py-10" data-testid="shared-plan">
      <header className="mb-6 flex items-center gap-3">
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-zk-text text-zk-surface"><ZikiMark className="h-3.5 w-auto" /></span>
        <div className="min-w-0">
          <p className="m-0 text-[12.5px] text-zk-muted">{plan.ticket.organisationName} · #{plan.ticket.number} {plan.ticket.title}</p>
          <h1 className="m-0 text-2xl font-bold text-zk-text">Plan</h1>
        </div>
      </header>

      <article className="rounded-panel border border-zk-border bg-zk-surface p-5 sm:p-6">
        <p className="m-0 mb-3 text-[12.5px] text-zk-muted">
          {plan.version > 1 ? `Version ${plan.version} · ` : ""}By {plan.agentName ?? plan.authorName} · <LocalTime date={plan.updatedAt} />
          {plan.approvals.length ? ` · 👍 ${plan.approvals.length}` : ""}
        </p>
        <PlanDesigns designs={plan.designs} />
        <RichText content={plan.body} className="!mt-0 text-[15px]" />
      </article>

      <section aria-label="Plan Edit Suggestions" className="mt-6 rounded-panel border border-zk-border bg-zk-surface p-5 sm:p-6">
        <h2 className="m-0 mb-3 text-xs font-bold uppercase tracking-[0.08em] text-zk-muted">Plan Edit Suggestions</h2>
        <PlanSuggestionList suggestions={plan.suggestions} />
        <SharedPlanSuggestionForm token={token} asGuest={!member} />
      </section>
    </main>
  );
}
