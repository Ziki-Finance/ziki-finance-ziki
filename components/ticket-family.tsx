import Link from "next/link";
import { formatIssueNumber } from "@/lib/issue-number";
import { issuePath } from "@/lib/issue-ref";
import type { FamilyTicket } from "@/lib/ticket-parents";
import { GroupingTag } from "@/components/grouping-tag";
import { StatusBadge } from "@/components/work-feed";

export { GroupingTag };

/** #1501: where the ticket sits, as the sidebar's first card: every ancestor from the top down, each a link. */
export function ParentCard({ ancestors }: { ancestors: FamilyTicket[] }) {
  if (!ancestors.length) return null;
  return (
    <section aria-label="Part of" className="flex flex-col gap-2 rounded-panel border border-zk-border bg-zk-surface px-4 py-3.5">
      <span className="text-xs font-bold uppercase tracking-[0.08em] text-zk-muted">Part of</span>
      <ol className="flex flex-col gap-1.5">
        {ancestors.map((ticket, index) => (
          <li key={ticket.id} className="flex min-w-0 items-start gap-2 text-sm" style={{ paddingLeft: `${Math.min(index, 4) * 14}px` }}>
            {index > 0 ? <span aria-hidden="true" className="text-zk-muted">↳</span> : null}
            <GroupingTag grouping={ticket.grouping} size="sm" />
            <Link href={issuePath(ticket.projectRef, ticket.number)} className="min-w-0 wrap-anywhere font-semibold text-zk-accent hover:underline">
              <span className="tabular-nums">{formatIssueNumber(ticket.number)}</span> {ticket.title}
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** #1501: the tickets directly under this one, each with where it is. */
export function ChildTickets({ tickets, projectName }: { tickets: FamilyTicket[]; projectName: string }) {
  return (
    <section aria-label="Child tickets" className="rounded-panel border border-zk-border bg-zk-surface p-5 sm:p-6">
      <h2 className="text-xs font-bold uppercase tracking-[0.08em] text-zk-muted">Child tickets</h2>
      {tickets.length ? (
        <ul className="mt-3 flex flex-col divide-y divide-zk-border">
          {tickets.map((ticket) => (
            <li key={ticket.id} className="flex items-center gap-2 py-2 text-sm">
              <GroupingTag grouping={ticket.grouping} size="sm" />
              <Link href={issuePath(ticket.projectRef, ticket.number)} className="min-w-0 flex-1 truncate text-zk-text hover:text-zk-accent hover:underline">
                <span className="tabular-nums text-zk-muted">{formatIssueNumber(ticket.number)}</span> {ticket.title}
              </Link>
              {ticket.projectName !== projectName ? <span className="shrink-0 text-xs text-zk-muted">{ticket.projectName}</span> : null}
              <StatusBadge substatus={ticket.substatus} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-zk-muted">
          Nothing sits under it yet. Open another ticket and choose Set parent in its ⋯ menu.
        </p>
      )}
    </section>
  );
}
