import Link from "next/link";
import { formatIssueNumber } from "@/lib/issue-number";
import type { DashboardClaim, DashboardSendBack } from "@/lib/agents/agent-dashboard";
import { agentsLink, agentsMutedClass, agentsSurface } from "@/app/(app)/settings/agents/agents-ui";

/**
 * An agent's work at a glance (#1634): what it holds now and how long each claim has left, and the deliveries that
 * were sent back, with why and what clears it. For its owner and its organisation's members.
 */
export function AgentWorkBoard({ agentName, claims, sendBacks }: { agentName: string; claims: DashboardClaim[]; sendBacks: DashboardSendBack[] }) {
  return (
    <section className="space-y-4" aria-labelledby="work-heading" data-testid="agent-work-board">
      <h2 id="work-heading" className="text-xl font-extrabold text-zk-text">
        Work
      </h2>

      <div className={`${agentsSurface} space-y-3 p-5`}>
        <h3 className="text-sm font-bold text-zk-text">Claims it holds</h3>
        {claims.length === 0 ? (
          <p className={agentsMutedClass}>{agentName} holds no claims right now.</p>
        ) : (
          <ul className="m-0 list-none space-y-2 p-0">
            {claims.map((claim) => (
              <li key={claim.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <Link href={claim.href} className={`min-w-0 text-sm ${agentsLink}`}>
                  {formatIssueNumber(claim.issueNumber)} {claim.issueTitle}
                </Link>
                <span className={`text-xs ${claim.late ? "font-semibold text-zk-warn-fg" : "text-zk-muted"}`}>
                  {claim.projectName} · {claim.timeLeft}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className={`${agentsSurface} space-y-3 p-5`}>
        <h3 className="text-sm font-bold text-zk-text">Sent back</h3>
        {sendBacks.length === 0 ? (
          <p className={agentsMutedClass}>None of {agentName}&apos;s deliveries were sent back.</p>
        ) : (
          <ul className="m-0 list-none space-y-3 p-0">
            {sendBacks.map((entry) => (
              <li key={entry.id} className="space-y-0.5">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                  <Link href={entry.href} className={`min-w-0 text-sm ${agentsLink}`}>
                    {formatIssueNumber(entry.issueNumber)} {entry.issueTitle}
                  </Link>
                  <time dateTime={entry.createdAt} className="text-xs text-zk-muted">
                    {new Date(entry.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
                  </time>
                </div>
                <p className="m-0 text-sm font-semibold text-zk-warn-fg">{entry.label}</p>
                {entry.detail ? <p className="m-0 text-sm text-zk-text2">{entry.detail}</p> : null}
                <p className="m-0 text-xs text-zk-muted">What clears it: {entry.clears}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
