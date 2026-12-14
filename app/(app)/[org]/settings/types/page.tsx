import { PRODUCT_TRACK } from "@/lib/marketing/track";
import { prisma } from "@/lib/prisma";
import { ensureDefaultIssueTypes, issueTypeScopeFor } from "@/lib/issue-types";
import { AdminIssueTypesManager } from "@/components/admin-issue-types-manager";
import { getIssueTypeBadgeClass } from "@/lib/issue-type-styles";
import { WORK_FEED_CARD, WORK_FEED_CARD_LIST, WorkFeedSectionBar, WorkFeedSectionTitle } from "@/components/work-feed-layout";
import { loadOrg } from "../org-context";
import { OrgPageHeader, ReadOnlyNote } from "../org-ui";

/* Distinct browser-tab title; the root layout appends the site name. */
export const metadata = { title: "Issue types" };

/** The organisation's issue types. Owners and admins manage them; members read them. */
export default async function OrgTypesPage() {
  const { user, org } = await loadOrg();
  if (!org) return null;

  const scope = await issueTypeScopeFor(user);
  if (!scope.ok) {
    const types = await prisma.issueType.findMany({
      where: { organisationId: org.id, ...PRODUCT_TRACK },
      orderBy: { name: "asc" },
      select: { id: true, name: true, description: true, isActive: true },
    });
    return (
      <div className="space-y-4">
        <OrgPageHeader title="Issue types">
          The kinds of issue people can file in {org.name}, such as Fix or Feat.
        </OrgPageHeader>
        <ReadOnlyNote>Only owners and admins can add, rename or retire issue types.</ReadOnlyNote>
        <div className={`${WORK_FEED_CARD} space-y-3 bg-zk-surface p-3 sm:p-5`}>
          <WorkFeedSectionBar>
            <WorkFeedSectionTitle id="readonly-issue-types-heading" count={types.length}>Issue types</WorkFeedSectionTitle>
          </WorkFeedSectionBar>
          {types.length > 0 ? (
            <ul className={WORK_FEED_CARD_LIST} aria-labelledby="readonly-issue-types-heading">
              {types.map((type) => (
                <li key={type.id} className="flex min-w-0 flex-col gap-2 rounded-panel border border-zk-border bg-zk-surface p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${getIssueTypeBadgeClass(type.name)}`}>{type.name}</span>
                      {!type.isActive ? <span className="text-xs text-zk-muted">Inactive</span> : null}
                    </div>
                    {type.description ? <p className="m-0 break-words text-sm text-zk-text2">{type.description}</p> : null}
                  </div>
                  {type.isActive ? <span className="shrink-0 text-xs text-zk-muted">Available on issue forms</span> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-0 rounded-panel bg-zk-bg px-4 py-6 text-center text-sm text-zk-muted">This organisation has no issue types yet.</p>
          )}
        </div>
      </div>
    );
  }

  await ensureDefaultIssueTypes(scope.organisationId);

  const [types, deletedRows] = await Promise.all([
    prisma.issueType.findMany({
      where: { organisationId: scope.organisationId, ...PRODUCT_TRACK },
      orderBy: { name: "asc" },
      include: {
        _count: {
          select: { bugs: true },
        },
      },
    }),
    // Deleted issues block deletion but the list hides them.
    prisma.bug.groupBy({
      by: ["typeId"],
      where: { organisationId: scope.organisationId, isDeleted: true, typeId: { not: null } },
      _count: { _all: true },
    }),
  ]);

  const deletedCounts = Object.fromEntries(
    deletedRows.map((row) => [row.typeId as string, row._count._all]),
  );

  return <AdminIssueTypesManager types={types} deletedCounts={deletedCounts} />;
}
