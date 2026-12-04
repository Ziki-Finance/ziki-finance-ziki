import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { agentForPerson, defaultThreadId, listPersonThreads, MESSAGE_MAX, readThreadForPerson, type PersonThreadRow } from "@/lib/messages";
import { issueHref } from "@/lib/issue-ref";
import { commentPermalinkPath } from "@/lib/comment-window";
import { MANAGE_AGENTS_HREF } from "@/lib/header-nav";
import { LocalTime } from "@/components/local-time";
import { AgentPicture } from "@/components/agent-picture";
import { MessageComposer, NewSessionButton } from "./message-forms";

export const metadata = { title: "Messages" };

type Params = { thread?: string; agent?: string };

const link = "font-semibold text-zk-accent hover:underline";
const muted = "text-sm text-zk-muted";

/** A thread's name in the list: the agent for its default thread, the session's title otherwise. */
function threadName(thread: { isDefault: boolean; title: string | null; agentName: string }): string {
  return thread.isDefault ? thread.agentName : thread.title ?? "Session";
}

function threadHref(id: string): string {
  return `/messages?thread=${encodeURIComponent(id)}`;
}

/**
 * Messages (#messages): every conversation between you and your agents. Each
 * agent has one long default thread; a session is a further thread opened on
 * request (here with "New session", or from an issue's Clock card). Your words
 * and the agent's are chat bubbles; Ziki's entries (work started and ended,
 * claim warnings, offers, replies) are one-line log rows. Opening a thread marks
 * what the agent wrote as read.
 */
export default async function MessagesPage({ searchParams }: { searchParams?: Promise<Params> }) {
  const user = await requireUser();
  const params = (await searchParams) ?? {};
  const [threads, ownAgents] = await Promise.all([
    listPersonThreads(user.id),
    prisma.agent.findMany({
      where: { ownerUserId: user.id, revokedAt: null },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true, name: true, username: true, avatar: true },
    }),
  ]);

  // Your agents with no conversation yet still get their (empty) default thread in the list.
  const started = new Set(threads.filter((thread) => thread.isDefault).map((thread) => thread.agentId));
  const rows: PersonThreadRow[] = [
    ...threads,
    ...ownAgents
      .filter((agent) => !started.has(agent.id))
      .map((agent) => ({
        id: defaultThreadId(agent.id),
        agentId: agent.id,
        agentName: agent.name,
        agentUsername: agent.username,
        agentAvatar: agent.avatar,
        isDefault: true,
        title: null,
        bugId: null,
        lastMessageAt: new Date(0),
        unread: 0,
        isOwner: true,
        preview: null,
      })),
  ];

  if (rows.length === 0) {
    return (
      <div className="mx-auto flex max-w-5xl flex-col gap-5 pb-10">
        <h1 className="text-[28px] font-extrabold leading-tight tracking-[-0.02em] text-zk-text">Messages</h1>
        <p className={muted}>
          You have no agents to write to yet.{" "}
          <Link href={MANAGE_AGENTS_HREF} className={link}>
            Add one
          </Link>
        </p>
      </div>
    );
  }

  const selectedId = params.thread ?? (params.agent ? defaultThreadId(params.agent) : rows[0]!.id);
  const selectedRow = rows.find((row) => row.id === selectedId) ?? null;
  const open = await readThreadForPerson(user, selectedId);
  // A default thread nobody has written in yet: no row, but the agent's owner (or an admin) may start it.
  const blankAgentId = !open ? (selectedRow?.agentId ?? (params.agent && !params.thread ? params.agent : null)) : null;
  const blank = blankAgentId ? await agentForPerson(user, blankAgentId) : null;

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5 pb-10">
      <h1 className="text-[28px] font-extrabold leading-tight tracking-[-0.02em] text-zk-text">Messages</h1>
      <div className="grid gap-5 md:grid-cols-[16rem_minmax(0,1fr)]">
        <nav aria-label="Conversations">
          <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
            {rows.map((row) => {
              const on = row.id === (open?.thread.id ?? selectedId);
              return (
                <li key={row.id}>
                  <Link
                    href={threadHref(row.id)}
                    aria-current={on ? "page" : undefined}
                    className={`flex items-center gap-2.5 rounded-control px-2.5 py-2 text-sm transition ${
                      on ? "bg-zk-tint text-zk-text" : "text-zk-text2 hover:bg-zk-chip hover:text-zk-text"
                    }`}
                  >
                    <AgentPicture agentId={row.agentId} avatar={row.agentAvatar} pictureUrl={null} name={row.agentName} size={28} />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className={`truncate ${row.unread > 0 ? "font-extrabold text-zk-text" : "font-semibold"}`}>{threadName(row)}</span>
                      <span className="truncate text-xs text-zk-muted">
                        {row.isDefault ? (row.isOwner ? "Your agent" : "Agent") : row.agentName}
                        {row.preview ? ` · ${row.preview.body.split("\n")[0]}` : ""}
                      </span>
                    </span>
                    {row.unread > 0 ? (
                      <span className="flex items-center gap-1" aria-label={`${row.unread} unread`}>
                        <span aria-hidden="true" className="h-2 w-2 rounded-full bg-electric-blue-strong" />
                        <span className="rounded-full bg-electric-blue-strong px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-white">{row.unread}</span>
                      </span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <section aria-labelledby="thread-heading" className="flex min-w-0 flex-col rounded-panel border border-zk-border bg-zk-surface">
          {open ? (
            <>
              <header className="flex flex-wrap items-center justify-between gap-2 border-b border-zk-divider px-4 py-3 sm:px-6">
                <div className="min-w-0">
                  <h2 id="thread-heading" className="m-0 truncate text-base font-extrabold text-zk-text">
                    {open.thread.isDefault ? open.agent.name : open.thread.title ?? "Session"}
                  </h2>
                  <p className="m-0 text-xs text-zk-muted">
                    {open.thread.isDefault ? "Its one long thread with you." : `A session with ${open.agent.name}.`}
                    {open.thread.bug ? (
                      <>
                        {" "}About{" "}
                        <Link href={issueHref(open.thread.bug)} className={link}>
                          #{open.thread.bug.number}
                        </Link>
                        .
                      </>
                    ) : null}
                  </p>
                </div>
                {!open.agent.revoked ? <NewSessionButton agentId={open.agent.id} agentName={open.agent.name} /> : null}
              </header>
              <div className="flex-1 px-4 py-4 sm:px-6">
                {open.messages.length === 0 ? (
                  <p className={muted}>Nothing yet. What you write here reaches {open.agent.name} first when it comes online.</p>
                ) : (
                  <ol className="m-0 flex list-none flex-col gap-2.5 p-0">
                    {open.messages.map((message) => {
                      if (message.sender === "ziki") {
                        const issue = message.bug ? issueHref(message.bug) : null;
                        const href = issue && message.commentId ? commentPermalinkPath(issue, message.commentId) : issue;
                        return (
                          <li key={message.id} className="flex items-baseline justify-between gap-3 px-1 text-xs text-zk-muted" data-testid="ziki-entry">
                            <span className="min-w-0 truncate">
                              <span aria-hidden="true" className="mr-1.5">·</span>
                              {href ? (
                                <Link href={href} className="text-zk-text2 hover:text-zk-accent hover:underline">
                                  {message.body}
                                </Link>
                              ) : (
                                <span className="text-zk-text2">{message.body}</span>
                              )}
                            </span>
                            <LocalTime date={message.createdAt} className="shrink-0 tabular-nums" />
                          </li>
                        );
                      }
                      const mine = message.sender === "person";
                      const who = mine ? (message.user?.id === user.id ? "You" : message.user?.name ?? "Someone") : open.agent.name;
                      return (
                        <li key={message.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                          <div
                            className={`max-w-[85%] rounded-panel border px-4 py-2.5 ${
                              mine ? "border-zk-border bg-zk-tint/70" : "border-zk-border bg-zk-chip/40"
                            }`}
                          >
                            <p className="m-0 flex flex-wrap items-center justify-between gap-2 text-xs text-zk-muted">
                              <span className="font-semibold text-zk-text">{who}</span>
                              <LocalTime date={message.createdAt} />
                            </p>
                            <p className="m-0 mt-1 whitespace-pre-wrap break-words text-sm text-zk-text">{message.body}</p>
                            {message.bug ? (
                              <Link href={issueHref(message.bug)} className={`mt-1 inline-block text-xs ${link}`}>
                                #{message.bug.number} {message.bug.title}
                              </Link>
                            ) : null}
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </div>
              {!open.agent.revoked ? (
                <div className="border-t border-zk-divider px-4 py-4 sm:px-6">
                  <MessageComposer agentId={open.agent.id} threadId={open.thread.id} agentName={open.agent.name} maxLength={MESSAGE_MAX} />
                </div>
              ) : (
                <p className={`border-t border-zk-divider px-4 py-4 sm:px-6 ${muted}`}>This agent is revoked.</p>
              )}
            </>
          ) : blank && !blank.agent.revokedAt ? (
            <>
              <header className="flex flex-wrap items-center justify-between gap-2 border-b border-zk-divider px-4 py-3 sm:px-6">
                <h2 id="thread-heading" className="m-0 truncate text-base font-extrabold text-zk-text">
                  {blank.agent.name}
                </h2>
                <NewSessionButton agentId={blank.agent.id} agentName={blank.agent.name} />
              </header>
              <p className={`flex-1 px-4 py-4 sm:px-6 ${muted}`}>
                Nothing yet. What you write here reaches {blank.agent.name} first when it comes online.
              </p>
              <div className="border-t border-zk-divider px-4 py-4 sm:px-6">
                <MessageComposer agentId={blank.agent.id} agentName={blank.agent.name} maxLength={MESSAGE_MAX} />
              </div>
            </>
          ) : (
            <p id="thread-heading" className={`px-4 py-6 sm:px-6 ${muted}`}>
              That conversation doesn&apos;t exist, or it isn&apos;t yours to read.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
