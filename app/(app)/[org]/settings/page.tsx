import type { Metadata } from "next";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { Button } from "@/components/ui/button";
import { ZEDU_SLUG } from "@/lib/organisation";
import { ORGANISATION_NAME_MAX } from "@/lib/organisations";
import {
  renameOrganisationAction,
  setOrganisationArchivedAction,
  updateOrganisationReviewAction,
} from "@/app/(app)/organisations/actions";
import { manageBillingAction, subscribeAction } from "@/app/actions/billing";
import { prisma } from "@/lib/prisma";
import { REVIEW_CATEGORIES, REVIEW_CATEGORY_LABEL, REVIEW_CATEGORY_MEANING } from "@/lib/review-category";
import { REVIEW_APPROVAL_LIMITS } from "@/lib/workflow-config";
import { storageUse } from "@/lib/call-files";
import { formatBytes } from "@/lib/attachments";
import {
  EXTRA_MEMBER_PRICE_USD,
  INCLUDED_MEMBERS,
  PLAN_LABELS,
  SELF_HOSTED_PRICE_USD,
  STARTUP_PRICE_USD,
  monthlyPriceUsd,
  organisationLimits,
  paidPlanFor,
  planSettings,
  type PlanName,
  type PlanSettingsValues,
} from "@/lib/plans";
import { recordReturnFromCheckout } from "@/lib/billing";
import { loadOrg } from "./org-context";
import { formatMicroUsd, organisationUsageReport, type LlmUsageReport } from "@/lib/llm-budget";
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
  plan: "Plan",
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
 * Rename, archive or delete the organisation: owners (and the site super admin) only. Ticket review counts: owners and
 * admins.
 */
export default async function OrgSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string | string[]; notice?: string | string[]; section?: string | string[]; checkout?: string | string[] }>;
}) {
  const { user, org } = await loadOrg();
  if (!org) return null;
  const params = await searchParams;
  const requested = oneParam(params.section);
  const section = requested === "usage" || requested === "plan" || requested === "review" ||
    (requested === "lifecycle" && org.owner) ? requested : "general";
  const base = orgPath(org.slug);
  const options: { label: string; href: string; current: boolean }[] = [
    { label: sections.general, href: base, current: section === "general" },
    { label: sections.plan, href: base + "?section=plan", current: section === "plan" },
    { label: sections.usage, href: base + "?section=usage", current: section === "usage" },
    { label: sections.review, href: base + "?section=review", current: section === "review" },
  ];
  if (org.owner) {
    options.push({ label: sections.lifecycle, href: base + "?section=lifecycle", current: section === "lifecycle" });
  }
  const approval = section === "review" ? await prisma.organisation.findUnique({
    where: { id: org.id },
    select: { reviewApprovalsNeeded: true, escalatedReviewApprovalsNeeded: true },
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
  // #plans: back from Stripe Checkout, the new plan shows at once rather than when the webhook gets there.
  const checkout = section === "plan" ? oneParam(params.checkout) : undefined;
  if (checkout) await recordReturnFromCheckout(org.id, checkout).catch((error) => console.error("[plan] checkout return", error));
  const plan = section === "plan"
    ? await Promise.all([
      organisationLimits(prisma, org.id),
      storageUse(prisma, org.id),
      planSettings(prisma),
      organisationUsageReport(org.id),
      prisma.llmBudgetSettings.findUnique({ where: { id: "default" }, select: { freeDailyMicroUsd: true, paidDailyMicroUsd: true } }),
    ])
    : null;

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
            <OrganisationLlmAllowance report={llmUsage} planLink={base + "?section=plan"} />
            <p className="max-w-prose text-sm leading-6 text-zk-text2">
              Ziki uses this allowance to write up ideas from the web form and the LLM endpoint.
              When the allowance runs out, Ziki saves ideas as entered.
            </p>
            {org.admin ? <LlmUsageBreakdown report={llmUsage} /> : null}
          </div>
        </GeneralSection>
      ) : null}

      {plan ? (
        <GeneralSection id="plan">
          <PlanSection
            org={org}
            current={plan[0]}
            storage={plan[1]}
            settings={plan[2]}
            ai={plan[3]}
            aiDaily={{ free: plan[4]?.freeDailyMicroUsd ?? null, paid: plan[4]?.paidDailyMicroUsd ?? null }}
          />
        </GeneralSection>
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
          <details className="group mt-5 rounded-panel border border-zk-border bg-zk-surface">
            <summary className={"flex cursor-pointer list-none items-center justify-between gap-3 rounded-panel px-4 py-3 [&::-webkit-details-marker]:hidden " + CONTROL_FOCUS}>
              <span>
                <span className="block text-sm font-semibold text-zk-text">Why Jev holds a ticket</span>
                <span className="block text-xs text-zk-muted">Jev reads every new ticket, and names one of these reasons when it holds it for a person</span>
              </span>
              <svg aria-hidden="true" className="shrink-0 text-zk-muted group-open:rotate-180" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="m6 9 6 6 6-6" />
              </svg>
            </summary>
            <dl className="divide-y divide-zk-divider border-t border-zk-divider px-4 text-sm">
              {REVIEW_CATEGORIES.map((category) => (
                <div key={category} className="py-3">
                  <dt className="font-semibold text-zk-text">{REVIEW_CATEGORY_LABEL[category]}</dt>
                  <dd className="mt-1 text-zk-text2">{REVIEW_CATEGORY_MEANING[category]}</dd>
                </div>
              ))}
            </dl>
          </details>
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

/** The plans side by side (#plans), as the Plan section's grid shows them. */
type PlanCard = { name: PlanName | "self-hosted"; label: string; price: string; per: string; points: string[] };

function planCards(settings: PlanSettingsValues, aiDaily: { free: number | null; paid: number | null }): PlanCard[] {
  const ai = (micro: number | null) => (micro === null ? "No AI allowance" : `${formatMicroUsd(micro)} of AI a day`);
  const gb = (mb: number) => formatBytes(mb * 1024 * 1024);
  return [
    { name: "free", label: PLAN_LABELS.free, price: "$0", per: "forever", points: [`${gb(settings.freeStorageMb)} for files`, ai(aiDaily.free), "Security scans, with no limit"] },
    {
      name: "startup",
      label: PLAN_LABELS.startup,
      price: `$${STARTUP_PRICE_USD}`,
      per: "a month",
      points: [`1 to ${INCLUDED_MEMBERS} members`, `${gb(settings.startupStorageMb)} for files`, ai(aiDaily.paid), "Security scans, with no limit"],
    },
    {
      name: "business",
      label: PLAN_LABELS.business,
      price: `+$${EXTRA_MEMBER_PRICE_USD}`,
      per: `a month for each member from the ${INCLUDED_MEMBERS + 1}th`,
      points: ["Everything in Startup", `${gb(settings.extraMemberStorageMb)} more for each extra member`, "Security scans, with no limit"],
    },
    {
      name: "self-hosted",
      label: "Self-hosted",
      price: `$${SELF_HOSTED_PRICE_USD}`,
      per: "a month",
      points: ["Ziki on your own servers", "Enterprise support", "Security scans, with no limit"],
    },
  ];
}

/** The organisation's plan (#plans): what it is on, what it has used, and every plan side by side to upgrade from. */
function PlanSection({ org, current, storage, settings, ai, aiDaily }: {
  org: { id: string; owner: boolean };
  current: Awaited<ReturnType<typeof organisationLimits>>;
  storage: { usedBytes: number; quotaBytes: number };
  settings: PlanSettingsValues;
  ai: LlmUsageReport;
  aiDaily: { free: number | null; paid: number | null };
}) {
  const paidName = paidPlanFor(current.members);
  const price = monthlyPriceUsd(current.members);
  const ending = current.subscription?.cancelAtPeriodEnd ? current.subscription.currentPeriodEnd : null;
  const late = Boolean(current.subscription && !current.paid && ["past_due", "unpaid", "incomplete"].includes(current.subscription.status));
  const members = `${current.members} ${current.members === 1 ? "member" : "members"}`;

  /** What a card offers: yours, an upgrade, or why it isn't one now. */
  function cardAction(card: PlanCard) {
    if (card.name === current.name) return <p className="text-sm font-semibold text-zk-accent">Your plan</p>;
    if (card.name === "self-hosted") {
      return <Link href="/pricing#self-hosted" className="inline-flex h-9 w-full items-center justify-center rounded-control border border-zk-border px-4 text-sm font-semibold text-zk-text hover:bg-zk-chip">Talk to us</Link>;
    }
    if (card.name === "free") return <p className="text-sm text-zk-muted">Cancel any time in billing.</p>;
    // Startup and Business are one subscription: once there is one, the member count decides which it is.
    if (current.paid) return <p className="text-sm text-zk-muted">From member {INCLUDED_MEMBERS + 1}, each member adds ${EXTRA_MEMBER_PRICE_USD} a month.</p>;
    // Business only when there is someone past the fifth to pay for.
    if (card.name === "business" && current.members <= INCLUDED_MEMBERS) {
      return <p className="text-sm text-zk-muted">Starts by itself at member {INCLUDED_MEMBERS + 1}.</p>;
    }
    if (!org.owner) return <p className="text-sm text-zk-muted">Ask an owner to upgrade.</p>;
    return (
      <div className="space-y-2">
        <form action={subscribeAction}>
          <input type="hidden" name="organisationId" value={org.id} />
          <input type="hidden" name="plan" value={card.name} />
          <Button type="submit" className="w-full" aria-label={`Upgrade to ${card.label}`}>Upgrade</Button>
        </form>
        {card.name === "startup" && current.members > INCLUDED_MEMBERS ? (
          <p className="text-xs text-zk-muted">
            You have {current.members} members. Remove people in Team to keep to {INCLUDED_MEMBERS}; anyone past that is billed ${EXTRA_MEMBER_PRICE_USD} a month.
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <p className="text-sm text-zk-muted">You are on</p>
          <p className="text-2xl font-bold tracking-tight text-zk-text">{PLAN_LABELS[current.name]}</p>
          <p className="text-sm text-zk-text2">
            {current.paid ? `$${price} a month for ${members}.` : `Free for your ${members}.`}
          </p>
          {ending ? (
            <p className="text-sm text-zk-text2">Ends on {ending.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}.</p>
          ) : null}
          {late ? <p className="text-sm font-semibold text-zk-bad-fg">The last payment didn&apos;t go through. Update the card in billing.</p> : null}
        </div>
        {org.owner && current.subscription ? (
          <form action={manageBillingAction}>
            <input type="hidden" name="organisationId" value={org.id} />
            <Button type="submit" variant="secondary">Manage billing</Button>
          </form>
        ) : null}
      </div>

      <section aria-labelledby="plan-usage-heading" className="space-y-3">
        <h3 id="plan-usage-heading" className={SECTION_TITLE}>Usage</h3>
        <div className="grid gap-4 md:grid-cols-2">
          <section aria-label="File storage" className="space-y-2 rounded-panel border border-zk-border bg-zk-tint p-4 sm:p-5">
            <h4 className={SECTION_TITLE}>File storage</h4>
            <p className="text-sm text-zk-text2">
              <span className="text-3xl font-semibold tracking-tight text-zk-text tabular-nums">{formatBytes(storage.usedBytes)}</span>{" "}
              of {formatBytes(storage.quotaBytes)} used
            </p>
            <progress
              aria-label="File storage used"
              value={Math.min(storage.usedBytes, storage.quotaBytes)}
              max={storage.quotaBytes}
              className={"h-2 w-full overflow-hidden rounded-full [&::-webkit-progress-bar]:bg-zk-chip [&::-moz-progress-bar]:bg-zk-accent [&::-webkit-progress-value]:bg-zk-accent bg-zk-chip"}
            />
            <p className="text-sm text-zk-muted">Screenshots, recordings and other files on tickets and comments. When it is full, new files are refused.</p>
          </section>
          <OrganisationLlmAllowance report={ai} />
        </div>
      </section>

      <section aria-labelledby="plan-options-heading" className="space-y-3">
        <h3 id="plan-options-heading" className={SECTION_TITLE}>Plans</h3>
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {planCards(settings, aiDaily).map((card) => {
            const yours = card.name === current.name;
            return (
              <li
                key={card.name}
                aria-current={yours ? "true" : undefined}
                className={`flex flex-col gap-3 rounded-panel border p-4 ${yours ? "border-zk-accent bg-zk-tint ring-2 ring-zk-accent/20" : "border-zk-border bg-zk-surface"}`}
              >
                <div>
                  <p className="text-base font-bold text-zk-text">{card.label}</p>
                  <p className="text-sm text-zk-text2">
                    <span className="text-xl font-bold text-zk-text">{card.price}</span> {card.per}
                  </p>
                </div>
                <ul className="flex-1 space-y-2 text-sm text-zk-text2">
                  {card.points.map((point) => (
                    <li key={point} className="flex items-start gap-2">
                      <svg aria-hidden="true" viewBox="0 0 16 16" className="mt-0.5 h-4 w-4 shrink-0 rounded bg-zk-accent p-0.5 text-white">
                        <path d="m3.5 8.5 3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                      <span>{point}</span>
                    </li>
                  ))}
                </ul>
                <div>{cardAction(card)}</div>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
