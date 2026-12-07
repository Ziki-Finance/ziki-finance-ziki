import type { Metadata } from "next";
import Link from "next/link";
import { requireProject } from "@/lib/project-route";
import { categoryViewerFor, scopedPrisma } from "@/lib/category-access";
import { loadReleases } from "@/lib/releases";
import { issuePath } from "@/lib/issue-ref";
import { formatIssueNumber } from "@/lib/issue-number";

export const metadata: Metadata = { title: "Releases" };

const WHERE_CLASS: Record<string, string> = {
  "On prod": "bg-zk-ok-bg text-zk-ok-fg",
  "On staging": "bg-zk-info-bg text-zk-info-fg",
};

/**
 * `/<org>/<project>/releases` (#872): what changed, and is my fix live? The project's Live issues as release notes,
 * one release per week they went Live, each saying where it is now (On dev, On staging, On prod), with links to the
 * issue and its pull request.
 */
export default async function ReleasesPage({ params }: { params: Promise<{ org: string; project: string }> }) {
  const { org, project: slug } = await params;
  const { user, organisationId, project } = await requireProject(org, slug);
  // #category-access: work in a type this person may not see stays out of the notes too.
  const db = scopedPrisma(await categoryViewerFor(user, organisationId));
  const releases = await loadReleases(db, project.id);

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <header className="space-y-1">
        <h1 className="text-2xl font-extrabold text-zk-text">Releases</h1>
        <p className="text-sm text-zk-text2">What shipped in {project.name}, week by week, and where each change is now.</p>
      </header>

      {releases.length === 0 ? (
        <p className="rounded-panel border border-zk-border bg-zk-surface p-5 text-sm text-zk-text2">Nothing has gone Live in {project.name} yet.</p>
      ) : (
        releases.map((release) => (
          <section key={release.key} aria-labelledby={`release-${release.key}`} className="space-y-3">
            <h2 id={`release-${release.key}`} className="text-lg font-bold text-zk-text">
              {release.label} <span className="text-sm font-medium text-zk-muted">· {release.entries.length} {release.entries.length === 1 ? "change" : "changes"}</span>
            </h2>
            <ul className="m-0 list-none divide-y divide-zk-divider rounded-panel border border-zk-border bg-zk-surface p-0">
              {release.entries.map((entry) => (
                <li key={entry.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3">
                  <span className="min-w-0">
                    <Link href={issuePath(project.ref, entry.number)} className="text-sm font-semibold text-zk-text hover:underline">
                      <span className="tabular-nums text-zk-muted">{formatIssueNumber(entry.number)}</span> {entry.title}
                    </Link>
                    {entry.typeName ? <span className="ml-2 text-xs text-zk-muted">{entry.typeName}</span> : null}
                  </span>
                  <span className="flex items-center gap-3 text-xs">
                    {entry.pullRequestUrl ? (
                      <a href={entry.pullRequestUrl} target="_blank" rel="noreferrer" className="text-zk-accent hover:underline">
                        Pull request
                      </a>
                    ) : null}
                    <span className={`rounded-chip px-2 py-0.5 font-semibold ${WHERE_CLASS[entry.where] ?? "bg-zk-chip text-zk-text2"}`}>{entry.where}</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
