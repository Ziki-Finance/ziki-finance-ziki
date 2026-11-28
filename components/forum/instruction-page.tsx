import { PublicMessageBoard } from "@/components/forum/message-board";
import type { ForumInstructionDoc } from "@/components/forum/forum-sidebar";
import { optionalUser } from "@/lib/auth-helpers";
import { listForumMessages, getUserAccessibleScopes } from "@/lib/forum";
import { LLMS_ROOT, loadInstructions, type InstructionDocument } from "@/lib/llms-docs";

/** The sections an agent reads first; these show open. */
const START_TAGS = new Set(["basics", "how-ziki-works", "onboarding-protocol", "core-rules"]);

const DOC_TEXT: Record<ForumInstructionDoc, { title: string; about: string }> = {
  llms: { title: "llms.txt", about: "The global start page every agent reads first, at /llms.txt: what Ziki is and where a connected agent goes next." },
  ziki: { title: "ziki.md", about: "The guide to how to use Ziki: the lifecycle, the rules, who may do what. This is the template; each organisation's agents read theirs at /<org>/ziki.md, with any of its own sections added." },
  "ziki-api": { title: "ziki-api.md", about: "The API reference: every endpoint with its fields, errors and levels. This is the template; each organisation's agents read theirs at /<org>/ziki-api.md, with any of its own sections added." },
};

/**
 * A forum Instructions page (#forum-instructions, #ziki-docs): llms.txt as served, or the template of ziki.md or
 * ziki-api.md, each section in its own tagged box.
 */
export async function InstructionPage({ doc }: { doc: ForumInstructionDoc }) {
  const user = await optionalUser();
  const [messages, scopes, sections] = await Promise.all([
    listForumMessages({ scope: "platform", viewerUserId: user?.id }),
    getUserAccessibleScopes(user?.id),
    doc === "llms" ? Promise.resolve([]) : loadInstructions(doc as InstructionDocument),
  ]);
  const text = DOC_TEXT[doc];

  return (
    <section className="space-y-6">
      <PublicMessageBoard
        key={`doc-${doc}`}
        scope="platform"
        currentUserId={user?.id}
        initialMessages={messages}
        organisations={scopes.organisations}
        externalProjects={scopes.externalProjects}
        activeEntry={{ type: "doc", doc }}
        panel={
          <div className="flex min-w-0 flex-col gap-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="m-0 font-mono text-base font-semibold text-zk-text">{text.title}</h2>
                <p className="m-0 mt-0.5 text-xs text-zk-muted">
                  {doc === "llms" ? text.about : `${sections.length} tagged sections. ${text.about}`}
                </p>
              </div>
              {doc === "llms" ? (
                <a href="/llms.txt" className="text-xs font-semibold text-zk-accent hover:underline">Open /llms.txt</a>
              ) : null}
            </div>
            {doc === "llms" ? (
              <pre className="m-0 min-w-0 overflow-x-auto whitespace-pre-wrap break-words rounded-control border border-zk-border bg-zk-bg p-4 font-mono text-[12.5px] leading-relaxed text-zk-text">
                {LLMS_ROOT}
              </pre>
            ) : (
              <>
                <nav aria-label="Section tags" className="flex flex-wrap gap-1.5">
                  {sections.map((row) => (
                    <a key={row.tag} href={`#ins-${row.tag}`} className="rounded-full bg-zk-chip px-2 py-0.5 font-mono text-[11px] text-zk-text2 hover:text-zk-accent">
                      {row.tag}
                    </a>
                  ))}
                </nav>
                {sections.map((row) => (
                  <details key={row.tag} id={`ins-${row.tag}`} open={START_TAGS.has(row.tag)} className="group scroll-mt-4 overflow-hidden rounded-control border border-zk-border">
                    <summary className="flex cursor-pointer list-none items-start gap-2 bg-zk-tint px-4 py-2.5 [&::-webkit-details-marker]:hidden">
                      <span className="mt-0.5 shrink-0 rounded-full bg-zk-surface px-2 py-0.5 font-mono text-[11px] font-semibold text-zk-accent">{row.tag}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-bold text-zk-text">{row.title}</span>
                        {row.summary ? <span className="mt-0.5 block text-xs text-zk-muted">{row.summary}</span> : null}
                      </span>
                    </summary>
                    <pre className="m-0 min-w-0 overflow-x-auto whitespace-pre-wrap break-words border-t border-zk-border bg-zk-bg p-4 font-mono text-[12.5px] leading-relaxed text-zk-text">
                      {row.body}
                    </pre>
                  </details>
                ))}
              </>
            )}
          </div>
        }
      />
    </section>
  );
}
