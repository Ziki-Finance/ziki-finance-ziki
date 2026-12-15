import Link from "next/link";
import { formatIssueNumber } from "@/lib/issue-number";
import type { AgentHistoryTicket } from "@/lib/agents/agent-history";
import { LocalTime } from "@/components/local-time";
import { agentsMutedClass, agentsSurface } from "@/app/(app)/settings/agents/agents-ui";

/**
 * Every ticket the agent worked on, newest first (#agent-profile): the ticket, where it is now, how the agent's part
 * ended, and how often it claimed and delivered it.
 */
export function AgentWorkHistory({ agentName, tickets }: { agentName: string; tickets: AgentHistoryTicket[] }) {
  return (
    <section className="space-y-4" aria-labelledby="history-heading" data-testid="agent-work-history">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="history-heading" className="text-xl font-extrabold text-zk-text">
          Ticket by ticket
        </h2>
        {tickets.length > 0 ? (
          <span className="text-sm text-zk-muted">
            {tickets.length} {tickets.length === 1 ? "ticket" : "tickets"} · {tickets.filter((ticket) => ticket.shipped).length} shipped
          </span>
        ) : null}
      </div>
      {tickets.length === 0 ? (
        <p className={`${agentsSurface} p-5 ${agentsMutedClass}`}>{agentName} hasn&apos;t worked on a ticket here yet.</p>
      ) : (
        <ul className={`${agentsSurface} m-0 list-none divide-y divide-zk-divider p-0`}>
          {tickets.map((ticket) => (
            <li key={ticket.bugId}>
              <Link href={ticket.href} className="flex flex-col gap-1 px-5 py-3 transition hover:bg-zk-chip sm:flex-row sm:items-center sm:gap-4">
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-sm font-semibold text-zk-text">
                    <span className="font-normal text-zk-muted">{formatIssueNumber(ticket.number)}</span> {ticket.title}
                  </span>
                  <span className="mt-0.5 block text-xs text-zk-muted">
                    {ticket.projectName} · {ticket.outcome}
                    {ticket.deliveries > 0 ? ` · delivered ${ticket.deliveries === 1 ? "once" : `${ticket.deliveries} times`}` : ""}
                    {ticket.claims > 1 ? ` · claimed ${ticket.claims} times` : ""}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-3">
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${ticket.whereClass}`}>{ticket.where}</span>
                  <span className="w-20 text-right text-xs tabular-nums text-zk-muted">
                    <LocalTime date={ticket.at} />
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
