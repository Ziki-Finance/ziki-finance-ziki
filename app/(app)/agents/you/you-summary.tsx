import Link from "next/link";
import { Avatar } from "@/components/avatar";
import { LocalTime } from "@/components/local-time";
import { formatIssueNumber } from "@/lib/issue-number";
import { statusClass, statusLabels } from "@/lib/labels";
import { MEMBERSHIP_ROLE_LABELS } from "@/lib/organisations";
import type { PersonSummary, PersonTicket } from "@/lib/person-summary";
import { agentsLink, agentsMutedClass, agentsSurface } from "@/app/(app)/settings/agents/agents-ui";

/**
 * You (/agents/you): a summary of all your stuff in the organisation you are in. Your numbers (reported,
 * resolved, assigned, delivered for you, agents), your latest tickets in one list, and what is assigned to you that none of your
 * agents has claimed.
 */
export function YouSummary({ you, organisationName }: { you: PersonSummary; organisationName: string | null }) {
  const stats: { label: string; value: number }[] = [
    { label: "Reported", value: you.reported },
    { label: "Resolved", value: you.resolved },
    { label: "Assigned to you", value: you.assigned },
    { label: "Delivered for you", value: you.delivered },
    { label: "Agents", value: you.agents },
  ];
  return (
    <section aria-labelledby="you-heading" className={`${agentsSurface} space-y-5 p-5 sm:p-6`}>
      <div className="flex flex-wrap items-center gap-4">
        <Avatar name={you.name} image={you.image} size="lg" />
        <div className="min-w-0 flex-1">
          <h2 id="you-heading" className="break-words text-xl font-extrabold tracking-tight text-zk-text">
            {you.name} <span className="text-sm font-medium text-zk-muted">(you)</span>
          </h2>
          <p className={agentsMutedClass}>
            {you.organisationRole && organisationName ? `${MEMBERSHIP_ROLE_LABELS[you.organisationRole]} in ${organisationName} · ` : ""}
            Joined <LocalTime date={you.joinedAt} />
          </p>
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {stats.map((stat) => (
          <div key={stat.label} className="rounded-xl bg-zk-bg px-4 py-3">
            <dt className="text-xs font-medium text-zk-muted">{stat.label}</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums text-zk-text">{stat.value}</dd>
          </div>
        ))}
      </dl>

      <TicketList tickets={yourTickets(you)} />

      {you.unclaimed.length > 0 ? (
        <div className="space-y-2">
          <h3 className="text-sm font-bold text-zk-text">Assigned to you, no agent on it ({you.unclaimed.length})</h3>
          <ul className="m-0 list-none space-y-1 p-0">
            {you.unclaimed.map((issue) => (
              <li key={issue.id} className="break-words text-sm">
                <Link href={issue.path} className={agentsLink}>
                  {issue.title}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

type YourTicket = PersonTicket & { reported: boolean; assigned: boolean };

/** Your latest reported and assigned tickets as one list, newest first; a ticket that is both shows once. */
function yourTickets(you: PersonSummary): YourTicket[] {
  const byId = new Map<string, YourTicket>();
  for (const ticket of you.recentReported) byId.set(ticket.id, { ...ticket, reported: true, assigned: false });
  for (const ticket of you.recentAssigned) {
    const seen = byId.get(ticket.id);
    if (seen) seen.assigned = true;
    else byId.set(ticket.id, { ...ticket, reported: false, assigned: true });
  }
  return [...byId.values()].sort((a, b) => b.at.localeCompare(a.at));
}

function TicketList({ tickets }: { tickets: YourTicket[] }) {
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-bold text-zk-text">Your tickets</h3>
      {tickets.length === 0 ? (
        <p className={agentsMutedClass}>You haven&apos;t reported a ticket and nothing is assigned to you.</p>
      ) : (
        <ul className="m-0 list-none divide-y divide-zk-divider p-0">
          {tickets.map((ticket) => (
            <li key={ticket.id}>
              <Link href={ticket.href} className="flex items-center gap-3 py-2.5 text-sm transition hover:text-zk-accent">
                <span className="min-w-0 flex-1 break-words text-zk-text">
                  <span className="text-zk-muted">{formatIssueNumber(ticket.number)}</span> {ticket.title}
                </span>
                <span className="shrink-0 text-xs text-zk-muted">
                  {ticket.reported && ticket.assigned ? "Reported · Assigned" : ticket.reported ? "Reported" : "Assigned"}
                </span>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${statusClass[ticket.status]}`}>
                  {statusLabels[ticket.status]}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
