import type { Metadata } from "next";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { Button } from "@/components/ui/button";
import { ZEDU_SLUG } from "@/lib/organisation";
import { ORGANISATION_NAME_MAX } from "@/lib/organisations";
import {
  deleteOrganisationAction,
  renameOrganisationAction,
  setOrganisationArchivedAction,
  updateOrganisationHumanApprovalAction,
  updateOrganisationReviewAction,
} from "@/app/(app)/organisations/actions";
import { prisma } from "@/lib/prisma";
import { DEFAULT_HUMAN_APPROVAL_RULES_TEXT } from "@/lib/human-approval-defaults";
import { REVIEW_APPROVAL_LIMITS, WORKFLOW_LIMITS } from "@/lib/workflow-config";
import { loadOrg } from "./org-context";
import { organisationUsageReport } from "@/lib/llm-budget";
import { LlmBudgetLine, LlmUsageBreakdown } from "@/components/llm-usage-report";
import { financeHref } from "@/lib/finance-paths";
import Link from "next/link";
import { OrgMessages, OrgPageHeader, ReadOnlyNote, oneParam, orgCard } from "./org-ui";

export const metadata: Metadata = { title: "Organisation settings" };

const fieldClass =
  "min-w-0 flex-1 rounded-xl border border-zk-border bg-zk-surface px-3 py-1.5 text-sm text-zk-text";

/**
 * Rename, archive or delete the organisation: owners (and the site super admin) only. Its human approval rules and
 * count: owners and admins (#human-approval-gate).
 */
export default async function OrgSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string | string[]; notice?: string | string[] }>;
}) {
  const { org } = await loadOrg();
  if (!org) return null;
  const params = await searchParams;
  // #human-approval-gate: the organisation's own rules and approvals count.
  const approval = await prisma.organisation.findUnique({
    where: { id: org.id },
    select: { humanApprovalRules: true, humanApprovalsNeeded: true, reviewApprovalsNeeded: true, escalatedReviewApprovalsNeeded: true },
  });
  // #llm-budget: the organisation's daily LLM allowance and what it spent; who spent it, for owners and admins.
  const llmUsage = await organisationUsageReport(org.id);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <OrgPageHeader title="Settings">
        The organisation&apos;s name, and archiving or deleting it. Its URL id,{" "}
        <span className="font-mono">{org.slug}</span>, never changes, so existing links keep working.
      </OrgPageHeader>

      <OrgMessages error={oneParam(params.error)} notice={oneParam(params.notice)} />

      {org.owner ? null : (
        <ReadOnlyNote>Only owners can rename, archive or delete {org.name}.</ReadOnlyNote>
      )}

      <section aria-labelledby="org-name" className={orgCard}>
        <h3 id="org-name" className="text-base font-semibold text-zk-text">
          Display name
        </h3>
        {org.owner ? (
          <form action={renameOrganisationAction} className="mt-3 space-y-2">
            <input type="hidden" name="organisationId" value={org.id} />
            <label htmlFor="organisation-name" className="sr-only">
              Display name
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                id="organisation-name"
                name="name"
                defaultValue={org.name}
                maxLength={ORGANISATION_NAME_MAX}
                required
                className={fieldClass}
              />
              <Button type="submit" variant="secondary">
                Save name
              </Button>
            </div>
            <p className="text-xs text-zk-muted">Shown in the header, the switcher and invites.</p>
          </form>
        ) : (
          <p className="mt-1 text-sm text-zk-text2">{org.name}</p>
        )}
      </section>

      <section aria-labelledby="org-llm-usage" className={orgCard}>
        <h3 id="org-llm-usage" className="text-base font-semibold text-zk-text">
          LLM usage
        </h3>
        <p className="mt-1 text-sm text-zk-text2">
          Ziki&apos;s LLM writes up ideas filed from the web form, and from agents that use the LLM endpoint. Each call is
          charged to {org.name}&apos;s daily allowance, which resets at midnight UTC. When it is used up, ideas are saved as
          typed.{" "}
          <Link href={financeHref("plan")} className="font-medium text-zk-accent hover:underline">Upgrade</Link> for a higher allowance.
        </p>
        <div className="mt-3 space-y-4">
          <LlmBudgetLine report={llmUsage} />
          {org.admin ? <LlmUsageBreakdown report={llmUsage} /> : null}
        </div>
      </section>

      <section aria-labelledby="org-human-approval" className={orgCard}>
        <h3 id="org-human-approval" className="text-base font-semibold text-zk-text">
          Human approval
        </h3>
        <p className="mt-1 text-sm text-zk-text2">
          Agents judge every idea they file against these rules, and a flagged idea is held for people to review. A pull request that needs a person&apos;s approval is held until enough people approve it.
        </p>
        <div className="mt-3 rounded-xl border border-zk-border bg-zk-tint/50 p-3">
          <p className="m-0 text-xs font-bold tracking-[0.06em] text-zk-muted uppercase">Default rules, always in force</p>
          <p className="m-0 mt-1 whitespace-pre-line text-[13px] text-zk-text2">{DEFAULT_HUMAN_APPROVAL_RULES_TEXT}</p>
        </div>
        {org.admin ? (
          <form action={updateOrganisationHumanApprovalAction} className="mt-3 space-y-3">
            <input type="hidden" name="organisationId" value={org.id} />
            <label htmlFor="organisation-human-approval-rules" className="block space-y-1 text-sm font-medium text-zk-text">
              {org.name}&apos;s rules
              <textarea
                id="organisation-human-approval-rules"
                name="humanApprovalRules"
                defaultValue={approval?.humanApprovalRules ?? ""}
                maxLength={8000}
                rows={5}
                placeholder="- New feature: anything that adds a paid plan."
                className="block w-full rounded-xl border border-zk-border bg-zk-surface px-3 py-2 text-sm text-zk-text"
              />
              <span className="block text-xs font-normal text-zk-muted">Added to the defaults in every project. Each project can add its own in Settings › Workflow.</span>
            </label>
            <label htmlFor="organisation-human-approvals-needed" className="block space-y-1 text-sm font-medium text-zk-text">
              Approvals needed
              <input
                id="organisation-human-approvals-needed"
                name="humanApprovalsNeeded"
                type="number"
                inputMode="numeric"
                min={WORKFLOW_LIMITS.humanApprovalsNeeded.min}
                max={WORKFLOW_LIMITS.humanApprovalsNeeded.max}
                step={1}
                required
                defaultValue={approval?.humanApprovalsNeeded ?? 1}
                className="block w-24 rounded-xl border border-zk-border bg-zk-surface px-3 py-1.5 text-sm text-zk-text"
              />
              <span className="block text-xs font-normal text-zk-muted">People (not its creator) who must approve a held pull request, in projects that don&apos;t set their own.</span>
            </label>
            <Button type="submit" variant="secondary">
              Save human approval
            </Button>
          </form>
        ) : (
          <div className="mt-3 space-y-1 text-sm text-zk-text2">
            {approval?.humanApprovalRules ? <p className="m-0 whitespace-pre-line">{approval.humanApprovalRules}</p> : <p className="m-0">No rules of its own.</p>}
            <p className="m-0">Approvals needed: <span className="tabular-nums">{approval?.humanApprovalsNeeded ?? 1}</span></p>
          </div>
        )}
      </section>

      <section aria-labelledby="org-ticket-review" className={orgCard}>
        <h3 id="org-ticket-review" className="text-base font-semibold text-zk-text">
          Ticket review
        </h3>
        <p className="mt-1 text-sm text-zk-text2">
          Jev judges every new ticket the moment it is filed: it is Open at once, or stays in Feedback for review or escalated review until enough people approve it (its filer may be one). One rejection closes it. A held ticket keeps the count it was held with.
        </p>
        {org.admin ? (
          <form action={updateOrganisationReviewAction} className="mt-3 space-y-3">
            <input type="hidden" name="organisationId" value={org.id} />
            <label htmlFor="organisation-review-approvals" className="block space-y-1 text-sm font-medium text-zk-text">
              Approvals for review
              <input
                id="organisation-review-approvals"
                name="reviewApprovalsNeeded"
                type="number"
                inputMode="numeric"
                min={REVIEW_APPROVAL_LIMITS.min}
                max={REVIEW_APPROVAL_LIMITS.max}
                step={1}
                required
                defaultValue={approval?.reviewApprovalsNeeded ?? 1}
                className="block w-24 rounded-xl border border-zk-border bg-zk-surface px-3 py-1.5 text-sm text-zk-text"
              />
            </label>
            <label htmlFor="organisation-escalated-review-approvals" className="block space-y-1 text-sm font-medium text-zk-text">
              Approvals for escalated review
              <input
                id="organisation-escalated-review-approvals"
                name="escalatedReviewApprovalsNeeded"
                type="number"
                inputMode="numeric"
                min={REVIEW_APPROVAL_LIMITS.min}
                max={REVIEW_APPROVAL_LIMITS.max}
                step={1}
                required
                defaultValue={approval?.escalatedReviewApprovalsNeeded ?? 2}
                className="block w-24 rounded-xl border border-zk-border bg-zk-surface px-3 py-1.5 text-sm text-zk-text"
              />
            </label>
            <Button type="submit" variant="secondary">
              Save idea review
            </Button>
          </form>
        ) : (
          <div className="mt-3 space-y-1 text-sm text-zk-text2">
            <p className="m-0">Approvals for review: <span className="tabular-nums">{approval?.reviewApprovalsNeeded ?? 1}</span></p>
            <p className="m-0">Approvals for escalated review: <span className="tabular-nums">{approval?.escalatedReviewApprovalsNeeded ?? 2}</span></p>
          </div>
        )}
      </section>

      {org.owner ? (
        org.slug === ZEDU_SLUG ? (
          <section className={orgCard}>
            <p className="text-sm text-zk-text2">
              Zedu is the default organisation and can&apos;t be archived or deleted.
            </p>
          </section>
        ) : (
          <section aria-labelledby="org-danger" className="rounded-panel border border-zk-bad-bd bg-zk-surface p-4 sm:p-6">
            <h3 id="org-danger" className="text-base font-semibold text-zk-bad-fg">
              Archive or delete
            </h3>

            <form action={setOrganisationArchivedAction} className="mt-3 space-y-1">
              <input type="hidden" name="organisationId" value={org.id} />
              <input type="hidden" name="archived" value="true" />
              <p className="text-sm font-medium text-zk-text">Archive organisation</p>
              <p className="text-xs text-zk-muted">
                Archiving hides it from the switcher and nobody can open it. Its issues and members stay,
                read-only. An owner can restore it from the organisations list.
              </p>
              <div className="pt-1">
                <ConfirmSubmitButton
                  variant="secondary"
                  confirm={{
                    title: `Archive ${org.name}?`,
                    body: "Nobody can open it until an owner restores it from the organisations list.",
                    confirmLabel: "Archive organisation",
                  }}
                >
                  Archive organisation
                </ConfirmSubmitButton>
              </div>
            </form>

            <form action={deleteOrganisationAction} className="mt-5 space-y-2 border-t border-zk-border pt-4">
              <input type="hidden" name="organisationId" value={org.id} />
              <p className="text-sm font-medium text-zk-text">Delete organisation</p>
              <p className="text-xs text-zk-muted">
                Deleting is permanent and only works when the organisation has no issues, agents or
                other members. Otherwise archive it instead.
              </p>
              <label htmlFor="confirm-organisation-name" className="block text-xs text-zk-text2">
                Type <span className="font-semibold text-zk-text">{org.name}</span> to confirm
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  id="confirm-organisation-name"
                  name="confirmName"
                  placeholder={org.name}
                  autoComplete="off"
                  required
                  className={fieldClass}
                />
                <ConfirmSubmitButton
                  confirm={{
                    title: `Delete ${org.name} permanently?`,
                    body: "This can't be undone.",
                    confirmLabel: "Delete organisation",
                  }}
                >
                  Delete organisation
                </ConfirmSubmitButton>
              </div>
            </form>
          </section>
        )
      ) : null}
    </div>
  );
}
