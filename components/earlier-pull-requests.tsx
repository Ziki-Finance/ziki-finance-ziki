"use client";

import { formatProofLinkLabel } from "@/lib/proof-links";

export type PullRequestLinkRow = {
  id: string;
  url: string;
  state: "current" | "superseded" | "abandoned";
  via: string;
  addedAt: string;
  addedBy: string | null;
  endedAt: string | null;
  endedReason: string | null;
  endedBy: string | null;
};

const VIA_LABEL: Record<string, string> = {
  delivery: "delivered",
  link: "linked",
  repair: "repaired",
  person: "edited",
  force_merge: "force-merged",
  github_reopened: "reopened on GitHub",
  backfill: "linked",
  other: "linked",
};

function day(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

/**
 * #1671: the ticket's pull request links over time, under Links. The current one is the GitHub PR above; earlier ones
 * (superseded by a later link, or abandoned by a manager agent with a reason) sit here, collapsed. Display only:
 * agents change links through the API.
 */
export function EarlierPullRequests({ links }: { links: PullRequestLinkRow[] }) {
  const earlier = links.filter((link) => link.state !== "current");
  if (earlier.length === 0) return null;

  return (
    <section aria-label="Earlier pull requests" className="rounded-panel border border-zk-border bg-zk-surface px-4 py-3.5 print:hidden">
      <details>
          <summary className="cursor-pointer text-xs font-bold uppercase tracking-[0.08em] text-zk-muted">
            Earlier pull requests ({earlier.length})
          </summary>
          <ul className="m-0 mt-2.5 list-none space-y-2.5 p-0">
            {earlier.map((link) => (
              <li key={link.id} className="text-[11px] leading-4 text-zk-muted">
                <span className="flex flex-wrap items-center gap-1.5">
                  <a href={link.url} target="_blank" rel="noopener noreferrer" title={link.url} className="break-all text-xs font-medium text-zk-text2 line-through decoration-zk-muted/60 hover:text-zk-accent hover:no-underline">
                    {formatProofLinkLabel(link.url)}
                  </a>
                  <span className={`rounded-full px-1.5 py-px text-[10px] font-semibold ${link.state === "abandoned" ? "bg-zk-warn-bg text-zk-warn-fg" : "bg-zk-chip text-zk-text2"}`}>
                    {link.state === "abandoned" ? "Abandoned" : "Replaced"}
                  </span>
                </span>
                <span className="mt-0.5 block">
                  {VIA_LABEL[link.via] ?? "linked"} {day(link.addedAt)}
                  {link.addedBy ? ` by ${link.addedBy}` : ""}
                  {link.endedAt ? ` · ${link.state === "abandoned" ? "abandoned" : "replaced"} ${day(link.endedAt)}${link.endedBy ? ` by ${link.endedBy}` : ""}` : ""}
                </span>
                {link.endedReason ? <span className="mt-0.5 block italic">“{link.endedReason}”</span> : null}
              </li>
            ))}
          </ul>
        </details>
    </section>
  );
}
