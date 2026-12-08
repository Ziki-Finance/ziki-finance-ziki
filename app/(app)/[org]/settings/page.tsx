import type { Metadata } from "next";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { Button } from "@/components/ui/button";
import { ZEDU_SLUG } from "@/lib/organisation";
import { ORGANISATION_NAME_MAX } from "@/lib/organisations";
import {
  renameOrganisationAction,
  setOrganisationArchivedAction,
  updateOrganisationHumanApprovalAction,
  updateOrganisationReviewAction,
} from "@/app/(app)/organisations/actions";
import { prisma } from "@/lib/prisma";
import { DEFAULT_HUMAN_APPROVAL_RULES, HUMAN_APPROVAL_KIND_NAMES, HUMAN_APPROVAL_KINDS, NO_HUMAN_APPROVAL_RULE } from "@/lib/human-approval-defaults";
import { REVIEW_APPROVAL_LIMITS, WORKFLOW_LIMITS } from "@/lib/workflow-config";
import { loadOrg } from "./org-context";
import { organisationUsageReport } from "@/lib/llm-budget";
import { LlmUsageBreakdown, OrganisationLlmAllowance } from "@/components/llm-usage-report";
import Link from "next/link";
import { OrgMessages, oneParam } from "./org-ui";

import { CONTROL_FOCUS, FIELD_CONTROL, SECTION_SUB, SECTION_TITLE } from "@/lib/ui-style";
import { orgPath } from "@/lib/project-paths";
import { DeleteOrganisationDialog } from "./delete-organisation-dialog";
import { GeneralSettingsMenu } from "./general-settings-menu";

export const metadata: Metadata = { title: "Organisation settings" };

const sections = {
  general: "Organisation details",
  usage: "LLM usage",
  approval: "Human approval",
  review: "Ticket review",
  lifecycle: "Archive or delete",
} as const;

type Section = keyof typeof sections;

function GeneralSection({ id, children }: {
  id: Section;
  children: React.ReactNode;
}) {
  const general = id === "general";
  return (
    <section
      aria-labelledby={general ? "organisation-details-heading" : "general-settings-heading"}
      className="min-w-0 rounded-panel border border-zk-border bg-zk-surface"
    >
      {general ? (
        <h3 id="organisation-details-heading" className="border-b border-zk-divider px-4 py-3 text-base font-semibold text-zk-text sm:px-6">
          {sections.general}
        </h3>
      ) : null}
      <div className="min-w-0 p-4 sm:p-6">{children}</div>
    </section>
  );
}

/**
 * Rename, archive or delete the organisation: owners (and the site super admin) only. Its human approval rules and
 * count: owners and admins (#human-approval-gate).
 */
export default async function OrgSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string | string[]; notice?: string | string[]; section?: string | string[] }>;
}) {
  const { org } = await loadOrg();
  if (!org) return null;
  const params = await searchParams;
  const requested = oneParam(params.section);
  const section = requested === "usage" || requested === "approval" || requested === "review" ||
    (requested === "lifecycle" && org.owner) ? requested : "general";
  const base = orgPath(org.slug);
  const options: { label: string; href: string; current: boolean }[] = [
    { label: sections.general, href: base, current: section === "general" },
    { label: sections.usage, href: base + "?section=usage", current: section === "usage" },
    { label: sections.approval, href: base + "?section=approval", current: section === "approval" },
    { label: sections.review, href: base + "?section=review", current: section === "review" },
  ];
  if (org.owner) {
    options.push({ label: sections.lifecycle, href: base + "?section=lifecycle", current: section === "lifecycle" });
  }
  // #human-approval-gate: the organisation's own rules and approvals count.
  const approval = section === "approval" || section === "review" ? await prisma.organisation.findUnique({
    where: { id: org.id },
    select: { humanApprovalRules: true, humanApprovalsNeeded: true, reviewApprovalsNeeded: true, escalatedReviewApprovalsNeeded: true },
  }) : null;
  const reviewLevels = [
    {
      name: "reviewApprovalsNeeded",
      label: "Standard review",
      description: "For tickets Jev holds for review before opening.",
      value: approval?.reviewApprovalsNeeded ?? 1,
    },
    {
      name: "escalatedReviewApprovalsNeeded",
      label: "Escalated review",
      description: "For tickets Jev escalates. Use at least the standard review count.",
      value: approval?.escalatedReviewApprovalsNeeded ?? 2,
    },
  ];
  // #llm-budget: the organisation's daily LLM allowance and what it spent; who spent it, for owners and admins.
  const llmUsage = section === "usage" ? await organisationUsageReport(org.id) : null;

  return (
    <div className="min-w-0 space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-zk-border pb-4">
        <div className="min-w-0">
          {section === "general" ? (
            <h2 id="general-settings-heading" className="text-2xl font-bold tracking-tight text-zk-text">General settings</h2>
          ) : (
            <>
              <Link href={base} className={"mb-1 inline-block rounded-sm text-sm font-medium text-zk-accent hover:underline " + CONTROL_FOCUS}>
                General settings
              </Link>
              <h2 id="general-settings-heading" className="text-2xl font-bold tracking-tight text-zk-text">{sections[section]}</h2>
            </>
          )}
        </div>
        <GeneralSettingsMenu options={options} />
      </header>

      <OrgMessages error={oneParam(params.error)} notice={oneParam(params.notice)} />

      {section === "general" ? (
        <GeneralSection id="general">
          {org.owner ? (
            <form action={renameOrganisationAction} className="space-y-2">
              <input type="hidden" name="organisationId" value={org.id} />
              <label htmlFor="organisation-name" className="text-sm font-medium text-zk-text">
                Display name
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  id="organisation-name"
                  name="name"
                  defaultValue={org.name}
                  maxLength={ORGANISATION_NAME_MAX}
                  required
                  className={FIELD_CONTROL + " h-9 sm:w-auto sm:max-w-80 sm:flex-1"}
                />
                <Button type="submit">
                  Save name
                </Button>
              </div>
              <p className="text-xs text-zk-muted">Shown in the header, the switcher and invites.</p>
            </form>
          ) : (
            <div>
              <p className="text-sm font-medium text-zk-text">Display name</p>
              <p className="mt-1 break-words text-sm text-zk-text2">{org.name}</p>
              <p className="mt-1 text-xs text-zk-muted">Only owners can change the display name.</p>
            </div>
          )}
          <dl className="mt-5 border-t border-zk-divider pt-4">
            <dt className="text-sm font-medium text-zk-text">URL identifier</dt>
            <dd className="mt-1 break-words font-mono text-sm text-zk-text2">{org.slug}</dd>
            <dd className="mt-1 text-xs text-zk-muted">Existing links keep working when you change the display name.</dd>
          </dl>
        </GeneralSection>
      ) : null}

      {llmUsage ? (
        <GeneralSection id="usage">
          <div className="space-y-5">
            <OrganisationLlmAllowance report={llmUsage} />
            <p className="max-w-prose text-sm leading-6 text-zk-text2">
              Ziki uses this allowance to write up ideas from the web form and the LLM endpoint.
              When the allowance runs out, Ziki saves ideas as entered.
            </p>
            {org.admin ? <LlmUsageBreakdown report={llmUsage} /> : null}
          </div>
        </GeneralSection>
      ) : null}

      {section === "approval" ? (
        <>
          <GeneralSection id="approval">
            <div className="mb-5 space-y-1">
              <h3 className={SECTION_TITLE}>Organisation policy</h3>
              <p className={SECTION_SUB}>Flagged ideas wait for human review. Set the default approval count for held pull requests.</p>
            </div>
            {org.admin ? (
              <form action={updateOrganisationHumanApprovalAction} className="space-y-5">
                <input type="hidden" name="organisationId" value={org.id} />
                <div className="space-y-2">
                  <label htmlFor="organisation-human-approval-rules" className="block text-sm font-semibold text-zk-text">
                    Additional approval rules
                  </label>
                  <p id="approval-rules-help" className="text-sm text-zk-muted">
                    These rules apply alongside Ziki’s defaults. Projects can add rules in Settings › Workflow.
                  </p>
                  <textarea
                    id="organisation-human-approval-rules"
                    name="humanApprovalRules"
                    aria-describedby="approval-rules-help"
                    defaultValue={approval?.humanApprovalRules ?? ""}
                    maxLength={8000}
                    rows={4}
                    placeholder="Example: Require approval for changes to paid plans."
                    className={FIELD_CONTROL + " block resize-y py-2"}
                  />
                </div>
                <div className="flex flex-wrap items-start gap-3 rounded-control border border-zk-border bg-zk-bg p-4 sm:items-center sm:justify-between">
                  <div className="min-w-0 flex-1 basis-52">
                    <label htmlFor="organisation-human-approvals-needed" className="block text-sm font-semibold text-zk-text">
                      Required approvals
                    </label>
                    <p id="approval-count-help" className="mt-1 text-sm text-zk-muted">
                      Applies to held pull requests unless the project sets its own count. The author’s approval does not count.
                    </p>
                  </div>
                  <input
                    id="organisation-human-approvals-needed"
                    name="humanApprovalsNeeded"
                    aria-describedby="approval-count-help"
                    type="number"
                    inputMode="numeric"
                    min={WORKFLOW_LIMITS.humanApprovalsNeeded.min}
                    max={WORKFLOW_LIMITS.humanApprovalsNeeded.max}
                    step={1}
                    required
                    defaultValue={approval?.humanApprovalsNeeded ?? 1}
                    className={FIELD_CONTROL + " h-9 max-w-24 tabular-nums"}
                  />
                </div>
                <div className="flex justify-end border-t border-zk-divider pt-4">
                  <Button type="submit">Save approval settings</Button>
                </div>
              </form>
            ) : (
              <dl className="divide-y divide-zk-divider rounded-control border border-zk-border bg-zk-bg text-sm">
                <div className="p-4">
                  <dt className="font-semibold text-zk-text">Additional approval rules</dt>
                  <dd className="mt-1 whitespace-pre-wrap wrap-anywhere text-zk-text2">
                    {approval?.humanApprovalRules || "No additional rules."}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3 p-4">
                  <dt className="font-semibold text-zk-text">Required approvals</dt>
                  <dd className="tabular-nums text-zk-text2">{approval?.humanApprovalsNeeded ?? 1}</dd>
                </div>
              </dl>
            )}
          </GeneralSection>
          <details className="group rounded-panel border border-zk-border bg-zk-surface">
            <summary className={"flex cursor-pointer list-none items-center justify-between gap-3 rounded-panel px-4 py-3 sm:px-6 [&::-webkit-details-marker]:hidden " + CONTROL_FOCUS}>
              <span>
                <span className="block text-sm font-semibold text-zk-text">Default approval rules</span>
                <span className="block text-xs text-zk-muted">Apply to every project</span>
              </span>
              <svg aria-hidden="true" className="shrink-0 text-zk-muted group-open:rotate-180" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="m6 9 6 6 6-6" />
              </svg>
            </summary>
            <dl className="divide-y divide-zk-divider border-t border-zk-divider px-4 text-sm sm:px-6">
              {HUMAN_APPROVAL_KINDS.map((kind) => (
                <div key={kind} className="py-3">
                  <dt className="font-semibold text-zk-text">{HUMAN_APPROVAL_KIND_NAMES[kind]}</dt>
                  <dd className="mt-1 text-zk-text2">{DEFAULT_HUMAN_APPROVAL_RULES[kind]}</dd>
                </div>
              ))}
              <div className="py-3">
                <dt className="font-semibold text-zk-text">Routine changes</dt>
                <dd className="mt-1 text-zk-text2 first-letter:uppercase">{NO_HUMAN_APPROVAL_RULE}</dd>
              </div>
            </dl>
          </details>
        </>
      ) : null}

      {section === "review" ? (
        <GeneralSection id="review">
          <div className="space-y-1">
            <h3 className={SECTION_TITLE}>Approvals required</h3>
            <p className={SECTION_SUB}>Set how many people must approve a ticket before it moves from Feedback to Open.</p>
          </div>
          {org.admin ? (
            <form action={updateOrganisationReviewAction} className="mt-4">
              <input type="hidden" name="organisationId" value={org.id} />
              <div className="divide-y divide-zk-divider border-y border-zk-divider">
                {reviewLevels.map(({ name, label, description, value }) => (
                  <div key={name} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-4">
                    <div className="space-y-1">
                      <label htmlFor={name} className="block text-sm font-semibold text-zk-text">{label}</label>
                      <p id={name + "-description"} className="text-sm text-zk-muted">{description}</p>
                    </div>
                    <input
                      id={name}
                      name={name}
                      aria-describedby={name + "-description"}
                      type="number"
                      inputMode="numeric"
                      min={REVIEW_APPROVAL_LIMITS.min}
                      max={REVIEW_APPROVAL_LIMITS.max}
                      step={1}
                      required
                      defaultValue={value}
                      className={FIELD_CONTROL + " h-9 max-w-20 text-center tabular-nums"}
                    />
                  </div>
                ))}
              </div>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <p className="max-w-prose text-xs text-zk-muted">Tickets already in review keep their original threshold.</p>
                <Button type="submit" className="ml-auto shrink-0">Save ticket review</Button>
              </div>
            </form>
          ) : (
            <dl className="mt-4 divide-y divide-zk-divider border-y border-zk-divider">
              {reviewLevels.map(({ name, label, value }) => (
                <div key={name} className="flex justify-between gap-3 py-4 text-sm">
                  <dt className="font-semibold text-zk-text">{label}</dt>
                  <dd className="tabular-nums text-zk-text2">{value} {value === 1 ? "approval" : "approvals"}</dd>
                </div>
              ))}
            </dl>
          )}
        </GeneralSection>
      ) : null}

      {section === "lifecycle" && org.owner ? (
        org.slug === ZEDU_SLUG ? (
          <GeneralSection id="lifecycle">
            <p className="text-sm text-zk-text2">
              Zedu is the default organisation and can&apos;t be archived or deleted.
            </p>
          </GeneralSection>
        ) : (
          <GeneralSection id="lifecycle">
            <form action={setOrganisationArchivedAction} className="space-y-4">
              <input type="hidden" name="organisationId" value={org.id} />
              <input type="hidden" name="archived" value="true" />
              <div className="max-w-prose space-y-1">
                <h3 className={SECTION_TITLE + " wrap-anywhere"}>Archive {org.name}</h3>
                <p className={SECTION_SUB}>
                  Archiving removes the organisation from the switcher and closes access. Its issues and members are kept.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-zk-border bg-zk-tint px-4 py-3">
                <p className="max-w-prose text-sm text-zk-text2">
                  An owner can restore it from <Link href="/organisations" className={"rounded-sm font-medium text-zk-accent underline underline-offset-2 " + CONTROL_FOCUS}>Organisations</Link>.
                </p>
                <ConfirmSubmitButton
                  variant="secondary"
                  className="shrink-0"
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
            <details className="group mt-5 rounded-control border border-zk-border open:border-zk-bad-bd">
              <summary className={"flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-control px-4 py-2 text-sm font-semibold text-zk-text hover:bg-zk-chip [&::-webkit-details-marker]:hidden " + CONTROL_FOCUS}>
                Permanently delete organisation
                <svg aria-hidden="true" className="shrink-0 text-zk-muted group-open:rotate-180" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </summary>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zk-bad-bd px-4 py-3">
                <p className="max-w-prose text-sm text-zk-text2">
                  Only organisations with no issues, agents or other members can be deleted.
                </p>
                <DeleteOrganisationDialog organisationId={org.id} name={org.name} />
              </div>
            </details>
          </GeneralSection>
        )
      ) : null}
    </div>
  );
}
