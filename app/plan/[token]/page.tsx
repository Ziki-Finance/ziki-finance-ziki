import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { optionalUser } from "@/lib/auth-helpers";
import { canContributeToProject } from "@/lib/project-permissions";
import { loadSharedPlan, planSharePath } from "@/lib/ticket-plan";
import { PlanContent } from "@/components/plan-designs";
import { LocalTime } from "@/components/local-time";
import { ZikiMark } from "@/components/ziki-mark";
import { PlanSuggestionList, SharedPlanSuggestionForm } from "@/components/plan-share";

export const dynamic = "force-dynamic";
/** The tab shows the plan's ticket (#plan-title), but only to those who may open it: a private plan stays "Plan". */
export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const robots = { index: false, follow: false };
  const plan = await loadSharedPlan((await params).token);
  if (!plan) return { title: "Plan", robots };
  let visible = plan.isPublic;
  if (!visible) {
    const user = await optionalUser();
    visible = user ? await canContributeToProject(user, plan.ticket.projectId, plan.ticket.organisationId) : false;
  }
  return { title: visible ? `Plan: ${plan.ticket.title}` : "Plan", robots };
}

/**
 * A plan's own page (#1713), at its unguessable link. Someone on the ticket always sees it; anyone else only once it is
 * made public, when they can suggest edits without joining the organisation. Edit suggestions are the plan's own, apart
 * from the ticket's, with private context kept off public links.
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

  // Public links expose only the current designs. Never publish replies informed by private project notes.
  const suggestions = member ? plan.suggestions : plan.suggestions
    .filter(s => s.from !== "ziki" && (!s.design || s.design.version === plan.version))
    .map(s => ({ ...s, thinking: false }));
  const screens = (member ? plan.versions : plan.versions.slice(0, 1)).map(v => ({ number: v.number, designs: v.designs }));
  const review = { token, asGuest: !member };
  return (
    <main className="mx-auto max-w-3xl px-5 py-10" data-testid="shared-plan">
      <header className="mb-6 flex items-center gap-3">
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-zk-text text-zk-surface"><ZikiMark className="h-3.5 w-auto" /></span>
        <div className="min-w-0">
          <p className="m-0 text-[12.5px] text-zk-muted">{plan.ticket.organisationName} · #{plan.ticket.number} {plan.ticket.title}</p>
          <h1 className="m-0 text-2xl font-bold text-zk-text">Plan</h1>
        </div>
      </header>

      {/* #plan-context: what this is about in simple words, the repository, and the ticket for people in the project. */}
      {plan.context || plan.ticket.repoUrl || (member && plan.ticket.path) ? (
        <section aria-label="Context" className="mb-4 rounded-panel border border-zk-border bg-zk-tint px-5 py-4 sm:px-6">
          {plan.context ? <p className="m-0 text-[15px] leading-relaxed text-zk-text">{plan.context}</p> : null}
          {plan.ticket.repoUrl || (member && plan.ticket.path) ? (
            <p className={`m-0 flex flex-wrap gap-x-4 gap-y-1 text-[13px] ${plan.context ? "mt-2" : ""}`}>
              {plan.ticket.repoUrl ? (
                <a href={plan.ticket.repoUrl} target="_blank" rel="noreferrer" className="font-semibold text-zk-accent hover:underline">
                  Repository: {plan.ticket.repoUrl.replace(/^https?:\/\/(www\.)?/, "")}
                </a>
              ) : null}
              {member && plan.ticket.path ? (
                <Link href={plan.ticket.path} className="font-semibold text-zk-accent hover:underline">
                  Open ticket #{plan.ticket.number}
                </Link>
              ) : null}
            </p>
          ) : null}
        </section>
      ) : null}

      <article className="rounded-panel border border-zk-border bg-zk-surface p-5 sm:p-6">
        <p className="m-0 mb-3 text-[12.5px] text-zk-muted">
          {plan.version > 1 ? `Version ${plan.version} · ` : ""}By {plan.agentName ?? plan.authorName} · <LocalTime date={plan.updatedAt} />
          {plan.approvals.length ? ` · 👍 ${plan.approvals.length}` : ""}
        </p>
        <PlanContent current key={plan.version} body={plan.body} designs={plan.designs} version={plan.version}
          versions={screens} suggestions={suggestions} review={review} />
      </article>


      <section aria-label="Discussion" className="mt-6 rounded-panel border border-zk-border bg-zk-surface p-5 sm:p-6">
        <h2 className="m-0 mb-3 text-xs font-bold uppercase tracking-[0.08em] text-zk-muted">Discussion</h2>
        <PlanSuggestionList version={plan.version} designThreads={plan.designThreads} suggestions={suggestions} review={review} screens={screens} />
        <SharedPlanSuggestionForm ticketReview={Boolean(plan.designReview)} token={token} asGuest={!member} approvedByMe={Boolean(user && plan.approvals.some((a) => a.userId === user.id))} />
      </section>
    </main>
  );
}
