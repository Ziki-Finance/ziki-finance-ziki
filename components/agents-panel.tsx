import Link from "next/link";
import { AgentAvatar } from "@/components/agent-avatar";
import { formatAgo } from "@/lib/format";
import { focusOf, isOnlineNow, nudgeNote, stepFor, type ProjectAgent } from "@/lib/agents/project-agents";
import { agentPageHref } from "@/lib/header-nav";
import { NudgeButton } from "@/components/nudge-button";

/** The first this many show; the rest sit behind "Show N more". */
const SHOWN = 8;

/** A row's one step: a small secondary button. */
const STEP_BUTTON =
  "inline-flex h-8 shrink-0 cursor-pointer items-center rounded-control border border-zk-border bg-zk-surface px-3 text-[13px] font-semibold text-zk-text hover:bg-zk-chip focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-electric-blue disabled:cursor-default disabled:opacity-60";

function AgentRow({ agent, viewerId, online, now }: { agent: ProjectAgent; viewerId: string; online: boolean; now: Date }) {
  const { text, claim } = focusOf(agent);
  const step = stepFor(agent, viewerId);
  const alert = agent.status === "stuck" || agent.status === "not_responding";
  const owner = agent.ownerUserId === viewerId ? "you" : agent.ownerName;
  return (
    <li className="flex items-center gap-3 py-2.5">
      <span className="relative shrink-0">
        <AgentAvatar agentId={agent.id} avatar={agent.avatar} size={36} />
        {online ? <span aria-hidden="true" className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-zk-surface bg-zk-ok-fg" /> : null}
      </span>
      <div className="min-w-0 flex-1">
        <p className="m-0 flex min-w-0 flex-wrap items-baseline gap-x-1.5 text-sm">
          <Link href={agentPageHref(agent.username)} className="truncate font-semibold text-zk-text hover:text-zk-accent hover:underline">
            {agent.name}
          </Link>
          {owner ? <span className="text-xs text-zk-muted">for {owner}</span> : null}
          {online ? null : (
            <span className="text-xs text-zk-muted">
              · {agent.lastSeenAt ? `seen ${formatAgo(now.getTime() - agent.lastSeenAt.getTime())}` : "never seen"}
            </span>
          )}
        </p>
        <p className={`m-0 mt-0.5 truncate text-[13px] ${alert ? "font-medium text-zk-bad-fg" : "text-zk-text2"}`}>
          {text}
          {claim ? (
            <>
              {" "}
              <Link href={claim.href} title={`#${claim.issueNumber} ${claim.issueTitle}`} className="text-zk-text hover:text-zk-accent hover:underline">
                <span className="text-zk-muted">#{claim.issueNumber}</span> {claim.issueTitle}
              </Link>
            </>
          ) : null}
        </p>
      </div>
      {step?.kind === "link" ? (
        <Link href={step.href} className={STEP_BUTTON}>
          {step.label}
        </Link>
      ) : step?.kind === "nudge" ? (
        <NudgeButton agentId={agent.id} issueId={step.claim.bugId} note={nudgeNote(step.claim.issueNumber)} label={step.label} className={STEP_BUTTON} />
      ) : null}
    </li>
  );
}

/** A list of agents, online first: the first SHOWN, the rest behind "Show N more". */
function AgentList({ agents, viewerId, now }: { agents: ProjectAgent[]; viewerId: string; now: Date }) {
  const row = (agent: ProjectAgent) => <AgentRow key={agent.id} agent={agent} viewerId={viewerId} online={isOnlineNow(agent, now)} now={now} />;
  return (
    <>
      <ul className="m-0 list-none divide-y divide-zk-divider p-0">{agents.slice(0, SHOWN).map(row)}</ul>
      {agents.length > SHOWN ? (
        <details className="group">
          <summary className="cursor-pointer list-none py-2 text-xs font-semibold text-zk-accent hover:underline group-open:hidden [&::-webkit-details-marker]:hidden">
            Show {agents.length - SHOWN} more
          </summary>
          <ul className="m-0 list-none divide-y divide-zk-divider border-t border-zk-divider p-0">{agents.slice(SHOWN).map(row)}</ul>
        </details>
      ) : null}
    </>
  );
}

/**
 * One list of agents on Settings (#online-agents): the viewer's own, or everyone else's at work in the project
 * picked (or every project). Online agents first, each with what it is on and the one thing the viewer can do about
 * it (stepFor); the rest with when they were last seen.
 */
export function AgentsPanel({
  id,
  title,
  description,
  empty,
  agents,
  viewerId,
  now,
}: {
  id: string;
  title: string;
  description: string;
  empty: string;
  agents: ProjectAgent[];
  viewerId: string;
  now: Date;
}) {
  const online = agents.filter((agent) => isOnlineNow(agent, now));
  const ordered = [...online, ...agents.filter((agent) => !isOnlineNow(agent, now))];
  return (
    <section aria-labelledby={id} className="rounded-panel border border-zk-border bg-zk-surface">
      <div className="px-5 pb-2 pt-5">
        <h2 id={id} className="flex items-center gap-2 text-base font-bold text-zk-text">
          {title}
          <span className="rounded-full bg-zk-chip px-2 py-px font-mono text-xs font-semibold tabular-nums text-zk-text2">{agents.length}</span>
          {online.length > 0 ? <span className="text-xs font-medium text-zk-ok-fg">{online.length} online</span> : null}
        </h2>
        <p className="mt-0.5 text-xs text-zk-muted">{description}</p>
      </div>
      <div className="px-5 pb-3">
        {agents.length === 0 ? <p className="m-0 py-2 text-sm text-zk-text2">{empty}</p> : <AgentList agents={ordered} viewerId={viewerId} now={now} />}
      </div>
    </section>
  );
}
