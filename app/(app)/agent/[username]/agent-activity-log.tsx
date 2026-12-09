import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { agentActionLabel } from "@/lib/agent-audit/labels";
import { issueHref } from "@/lib/issue-ref";
import { RelativeTime } from "@/components/relative-time";
import { agentsLink, agentsMutedClass } from "@/app/(app)/settings/agents/agents-ui";

const LIMIT = 100;

/**
 * The agent's activity, for its owner in its modal (#agent-activity): newest first, everything it did in every
 * organisation it works in, with each time a model connected with its key (and the client it said it was).
 */
export async function AgentActivityLog({ agentId, agentName }: { agentId: string; agentName: string }) {
  const events = await prisma.agentAuditEvent.findMany({
    where: { agentId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: LIMIT,
    select: {
      id: true,
      action: true,
      payload: true,
      createdAt: true,
      undoneAt: true,
      organisation: { select: { name: true } },
      bug: { select: { number: true, title: true, project: { select: { slug: true, organisation: { select: { slug: true } } } } } },
    },
  });

  return (
    <section className="space-y-4" aria-labelledby="activity-log-heading">
      <div className="space-y-1">
        <h2 id="activity-log-heading" className="text-xl font-extrabold text-zk-text">
          Activity
        </h2>
        <p className={agentsMutedClass}>What {agentName} did, newest first, and each time a model connected with its key.</p>
      </div>
      {events.length === 0 ? (
        <p className={agentsMutedClass}>Nothing yet.</p>
      ) : (
        <ol className="divide-y divide-zk-divider">
          {events.map((event) => {
            const connected = event.action === "agent.connected";
            const payload = (event.payload ?? {}) as { client?: string | null; firstTime?: boolean };
            return (
              <li key={event.id} className="flex items-start gap-3 py-2.5 text-sm">
                <span
                  className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${connected ? "bg-emerald-500" : "bg-zk-border"}`}
                  aria-hidden
                />
                <div className="min-w-0 flex-1">
                  <p className={`text-zk-text ${event.undoneAt ? "line-through opacity-60" : ""}`}>
                    <span className="font-semibold">
                      {connected ? (payload.firstTime ? "Connected for the first time" : "Connected") : agentActionLabel(event.action)}
                    </span>
                    {event.bug ? (
                      <>
                        {" "}
                        <Link href={issueHref(event.bug)} className={agentsLink}>
                          #{event.bug.number} {event.bug.title}
                        </Link>
                      </>
                    ) : null}
                  </p>
                  <p className="text-xs text-zk-muted">
                    {event.organisation.name}
                    {connected && payload.client ? <> · {payload.client}</> : null}
                  </p>
                </div>
                <span className="shrink-0 text-xs text-zk-muted">
                  <RelativeTime date={event.createdAt} />
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
