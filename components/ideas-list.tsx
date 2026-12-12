import { Fragment } from "react";
import { ReviewCategoryChip } from "@/components/review-category-chip";
import type { ReviewCategory } from "@/lib/review-category";
import Link from "next/link";
import { WorkSegmentFoot, WorkSegmentHeading } from "@/components/work-segment";
import type { WorkCategory } from "@/lib/work-category";
import { IdeaRowStatus } from "@/components/issue-row-status";
import { IdeaReviewBadge } from "@/components/idea-review-badge";
import type { ReviewStateValue } from "@/lib/idea-review-labels";
import { LocalTime } from "@/components/local-time";
import { PriorityPicker } from "@/components/priority-picker";
import { ticketPath, type ProjectRef } from "@/lib/project-paths";
import { SortHeader } from "@/components/sort-header";
import { DEFAULT_IDEA_SORT, IDEA_SORT_COOKIE } from "@/lib/list-sort";

export type IdeaListRow = {
  id: string;
  number: number;
  title: string;
  createdAt: Date;
  reporterName: string | null;
  /** Opened in place on the Overview (#work-feed): its summary and description, trimmed. */
  summary?: string | null;
  body?: string;
  /** The idea's own project, when the list shows several (#project-filter); the page's project otherwise. */
  ref?: ProjectRef;
  /** Its project's name, shown when the list holds every project. */
  projectName?: string | null;
  /** It was rejected (#idea-rejected), in review or by an owner. */
  rejected?: boolean;
  /** A manager agent archived it (#idea-archive): the reason in words, e.g. "Already implemented". */
  archived?: string | null;
  /** #jev-review: where review left it, and its approvals so far. */
  review?: { state: ReviewStateValue | null; approvals: number; needed: number | null } | null;
  /** The viewer may approve or reject it now (it is held, it isn't theirs, they haven't reviewed it). */
  canReview?: boolean;
  /** The viewer's own review of it, if any. */
  myReview?: "approve" | "reject" | null;
  /** The latest thing that happened to it: an edit, a review, a rejection or archiving. */
  lastUpdateAt?: Date;
  /** #1708: why Jev held it for a person, while it is held; null when it isn't, or Jev gave no reason. */
  reviewCategory?: ReviewCategory | null;
  designLabel?: string | null;
  /** #754: its follow-up questions have waited on the reporter for 72 hours. */
  waitingOnYou?: boolean;
  /** #1573: its priority, its vote count, the viewer's own vote, and whether they may vote. */
  priority?: { value: number | null; votes: number; yourVote: number | null; canVote: boolean };
};

/**
 * The Ideas tab's New ideas, Drafted and Rejected ideas lists (#idea-table, #idea-rejected). Ideas are not issues: they
 * have their own pages (their numbers come from the issues' sequence), take priority votes like issues (#1573), and leave this list once they
 * become issues: at once when Jev approves them, or once enough people approve them in review (#jev-review).
 */
export function IdeasList({ slug, ideas, empty, welcome, filters, sections, sort = DEFAULT_IDEA_SORT }: {
  slug: ProjectRef;
  ideas: IdeaListRow[];
  /** The list's sort, for the sortable column headers (#column-sort). */
  sort?: string;
  empty?: string;
  /** No open ideas yet: what Ziki is for, and a box to type the first one in. */
  welcome?: React.ReactNode;
  /** The section's status filters, shown after "Status" in the header row. */
  filters?: React.ReactNode;
  /**
   * New ideas grouped by kind (#work-segments): each kind's heading and count, the ideas shown under it (a few of
   * `ideas`, by id) and the link to all of that kind. Without it the ideas are one list.
   */
  sections?: { key: WorkCategory; label: string; add?: { href: string; label: string }; count: number; ids: string[]; href: string }[];
}) {
  if (ideas.length === 0 && welcome) return <>{welcome}</>;
  if (ideas.length === 0) {
    return (
      <div className="rounded-panel border border-zk-border bg-zk-surface px-4 py-12 text-center">
        <p className="font-bold text-zk-text">Nothing here right now.</p>
        <p className="mt-1.5 text-sm text-zk-muted">
          {empty ?? "Tickets waiting for review show up here until enough people approve them."}
        </p>
      </div>
    );
  }
  const renderRow = (idea: IdeaListRow, last: boolean) => (
              <li
                key={idea.id}
                data-testid="idea-row"
                className={`issues-row flex items-center gap-2 px-2 py-3.5 lg:gap-4 lg:px-4 ${
                  !last ? "border-b border-zk-divider" : ""
                }`}
              >
                <Link
                  href={ticketPath(idea.ref ?? slug, idea.number)}
                  className="flex min-h-11 min-w-0 flex-1 flex-col justify-center gap-0.5 rounded-md text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-electric-blue"
                >
                  {idea.reviewCategory ? <ReviewCategoryChip category={idea.reviewCategory} className="self-start" /> : null}
                  {idea.designLabel ? <span className="text-xs font-medium text-zk-muted">{idea.designLabel}</span> : idea.review ? <IdeaReviewBadge state={idea.review.state} approvals={idea.review.approvals} needed={idea.review.needed} className="self-start" /> : null}
                  <span className="issues-row-title text-sm font-semibold leading-snug text-zk-text">{idea.title}</span>
                  <span className="issues-row-meta flex flex-wrap items-center gap-2 text-xs text-zk-muted">
                    <span className="font-mono tabular-nums">Idea #{idea.number}</span>
                    {idea.projectName ? <span className="rounded bg-zk-chip px-1.5 py-px text-[11px] font-medium text-zk-text2">{idea.projectName}</span> : null}
                    {idea.reporterName ? <span>{idea.reporterName}</span> : null}
                    {idea.waitingOnYou ? <span className="rounded-full bg-zk-warn-bg px-1.5 py-px text-[11px] font-bold text-zk-warn-fg">Waiting on you</span> : null}
                    <LocalTime date={idea.createdAt} />
                    <span className="inline-flex min-w-0 md:sr-only">
                      <IdeaRowStatus rejected={idea.rejected} archived={idea.archived} review={idea.review} />
                    </span>
                  </span>
                </Link>
                <span className="hidden w-24 shrink-0 text-xs text-zk-muted md:block" data-testid="idea-last-update">
                  {idea.lastUpdateAt ? <LocalTime date={idea.lastUpdateAt} /> : null}
                </span>
                {idea.priority ? (
                  <span className="shrink-0">
                    <PriorityPicker target={{ kind: "issue", id: idea.id }} priority={idea.priority.value} votes={idea.priority.votes} yourVote={idea.priority.yourVote} canVote={idea.priority.canVote} />
                  </span>
                ) : null}
                {/* Where it stands: review with its approvals, rejected or archived. */}
                <span className="issues-status-cell hidden md:flex" style={{ width: 264, flexBasis: 264 }}>
                  <IdeaRowStatus rejected={idea.rejected} archived={idea.archived} review={idea.review} />
                  {idea.myReview ? <span className="ml-2 text-xs text-zk-muted">You {idea.myReview === "approve" ? "approved" : "rejected"} it</span> : null}
                </span>
              </li>
  );
  return (
    <section className="issues-results flex flex-col gap-3.5" aria-label="Ideas">
      <div className={`issues-table relative ${sections ? "issues-table--grouped" : ""}`}>
        <div>
          <div className="issues-table-heading">
            {/* Each column sorts the list on the server; the choice is kept in a cookie (#column-sort). */}
            <span className="min-w-0 flex-1">
              <SortHeader label="Ticket" current={sort} first="title" second="title_desc" firstDescending={false} cookie={IDEA_SORT_COOKIE} />
            </span>
            <span className="hidden w-24 shrink-0 md:block">
              <SortHeader label="Last update" current={sort} first="updated" second="updated_asc" cookie={IDEA_SORT_COOKIE} />
            </span>
            <span className="issues-status-cell justify-end" style={{ width: 264, flexBasis: 264 }}>
              {/* The column needs no label: its status filters say what it holds. */}
              {filters ?? <span className="sr-only">Status</span>}
            </span>
          </div>
          <ul>
            {sections
              ? sections.filter((section) => section.ids.length > 0).map((section) => (
                  <Fragment key={section.label}>
                    <WorkSegmentHeading label={section.label} add={section.add} />
                    {section.ids.map((id) => ideas.find((idea) => idea.id === id)).filter((idea): idea is IdeaListRow => Boolean(idea)).map((idea) => renderRow(idea, false))}
                    <WorkSegmentFoot href={section.href} label={section.label} count={section.count} shown={section.ids.length} />
                  </Fragment>
                ))
              : ideas.map((idea, index) => renderRow(idea, index === ideas.length - 1))}
          </ul>
        </div>
      </div>
    </section>
  );
}
