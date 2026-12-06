"use client";

import { useActionState, useState, useTransition, type ReactNode } from "react";
import { generateProjectDescriptionAction } from "@/app/actions/project-description";
import { updateProjectAction } from "@/app/(app)/projects/actions";
import type { ProjectActionResult } from "@/app/(app)/projects/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ProjectRewardRulesSection } from "@/components/project-reward-rules-section";
import type { ProjectRewardConfig } from "@/lib/rewards/config";
import { copyText } from "@/lib/clipboard";
import { DEFAULT_HUMAN_APPROVAL_RULES_TEXT } from "@/lib/human-approval-defaults";

type Saved = { result: ProjectActionResult | undefined; pending: boolean };

/**
 * One settings tab's form (#project-settings): it sends only its own fields, and the save leaves every other field
 * as it is.
 */
function ProjectForm({ slug, children }: { slug: string; children: (saved: Saved) => ReactNode }) {
  const [result, action, pending] = useActionState<ProjectActionResult | undefined, FormData>(updateProjectAction, undefined);
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="slug" value={slug} />
      {result?.error ? <p role="alert" className="rounded-xl bg-zk-bad-bg p-3 text-sm text-zk-bad-fg">{result.error}</p> : null}
      {children({ result, pending })}
      <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save settings"}</Button>
      {result && !result.error ? <span role="status" className="ml-3 text-sm text-zk-ok-fg">Settings saved.</span> : null}
    </form>
  );
}

function FieldError({ result, field }: { result: ProjectActionResult | undefined; field: string }) {
  if (result?.field !== field) return null;
  return <span className="text-xs text-zk-bad-fg">{result.fieldErrors?.[field] ?? result.error}</span>;
}

/** Details: the project's name. */
export function ProjectDetailsForm({ project }: { project: { slug: string; name: string } }) {
  return (
    <ProjectForm slug={project.slug}>
      {({ result }) => (
          <label htmlFor="project-name" className="block space-y-1 text-sm font-medium text-zk-text">Project name
            <Input id="project-name" name="name" defaultValue={project.name} minLength={2} maxLength={60} required />
            <FieldError result={result} field="name" />
          </label>
      )}
    </ProjectForm>
  );
}

/** Project notes › Guidance for agents: the project's brief. */
export function ProjectGuidanceForm({ project }: { project: { slug: string; goal: string | null } }) {
  const [goal, setGoal] = useState(project.goal ?? "");
  const [descriptionDetails, setDescriptionDetails] = useState("");
  const [descriptionMessage, setDescriptionMessage] = useState<string | null>(null);
  const [generatingDescription, startDescription] = useTransition();
  return (
    <ProjectForm slug={project.slug}>
      {({ pending }) => (
        <>
          <label htmlFor="project-goal" className="block space-y-1 text-sm font-medium text-zk-text">Project Brief &amp; Context for Agents
            <Textarea id="project-goal" name="goal" value={goal} onChange={event => setGoal(event.target.value)} maxLength={4000} rows={6} aria-describedby="project-goal-hint" placeholder="Explain what this project is building, who it is for, and how the final product should work." />
            <span id="project-goal-hint" className="block text-xs font-normal text-zk-muted">Agents read this context when working on your project. Markdown is supported. Maximum 4,000 characters.</span>
          </label>
          {!project.goal?.trim() && !goal.trim() ? (
            <section className="space-y-2 rounded-panel border border-zk-border bg-zk-bg p-4" aria-label="Ziki description assistant">
              <label htmlFor="description-details" className="block text-sm font-medium">Draft a description with Ziki</label>
              <p className="text-xs leading-5 text-zk-muted">No connected agent needed. Tell Ziki what the project does and who it is for. Review and edit the draft before saving.</p>
              <Textarea id="description-details" value={descriptionDetails} onChange={event => setDescriptionDetails(event.target.value)} maxLength={1500} rows={3} placeholder="For example: A mobile app that helps students organise their study schedule." />
              <Button type="button" variant="secondary" disabled={generatingDescription || pending} onClick={() => startDescription(async () => {
                setDescriptionMessage(null);
                try {
                  const drafted = await generateProjectDescriptionAction({ slug: project.slug, details: descriptionDetails });
                  if (drafted.ok) { setGoal(current => current.trim() ? current : drafted.description); setDescriptionMessage("Draft ready. Review and edit the description, then save your project settings to publish it."); }
                  else setDescriptionMessage(drafted.error);
                } catch { setDescriptionMessage("The draft couldn't be generated. Your text is unchanged; please try again."); }
              })}>{generatingDescription ? "Drafting…" : "Generate description with Ziki"}</Button>
            </section>
          ) : null}
          {descriptionMessage ? <p role="status" className="text-sm text-zk-text2">{descriptionMessage}</p> : null}
        </>
      )}
    </ProjectForm>
  );
}

/**
 * Workflow › Human approval rules (#human-approval-gate): the project's own rules for what needs a person's approval.
 * The defaults and the organisation's rules always apply too; these are added after them.
 */
export function ProjectApprovalRulesForm({ project, organisationRules }: { project: { slug: string; humanApprovalRules: string | null }; organisationRules: string | null }) {
  return (
    <ProjectForm slug={project.slug}>
      {({ result }) => (
        <>
          <div className="space-y-1 rounded-xl border border-zk-border bg-zk-tint/50 p-4 text-sm text-zk-text">
            <p className="m-0 text-xs font-bold tracking-[0.06em] text-zk-muted uppercase">Default rules, always in force</p>
            <p className="m-0 whitespace-pre-line text-[13px] text-zk-text2">{DEFAULT_HUMAN_APPROVAL_RULES_TEXT}</p>
            {organisationRules ? (
              <>
                <p className="m-0 pt-2 text-xs font-bold tracking-[0.06em] text-zk-muted uppercase">The organisation&apos;s rules</p>
                <p className="m-0 whitespace-pre-line text-[13px] text-zk-text2">{organisationRules}</p>
              </>
            ) : null}
          </div>
          <label htmlFor="project-human-approval-rules" className="block space-y-1 text-sm font-medium text-zk-text">This project&apos;s rules
            <Textarea id="project-human-approval-rules" name="humanApprovalRules" defaultValue={project.humanApprovalRules ?? ""} maxLength={8000} rows={5} aria-describedby="project-human-approval-hint" placeholder="- Design change: anything on the checkout page." />
            <span id="project-human-approval-hint" className="block text-xs font-normal text-zk-muted">Added to the rules above. Agents judge every idea against all of them when they give a verdict: an idea that needs approval is held until enough people approve it. Maximum 8,000 characters.</span>
            <FieldError result={result} field="humanApprovalRules" />
          </label>
        </>
      )}
    </ProjectForm>
  );
}

/** Code: where the code lives and where it runs (the main repository, staging, the live site and store pages). */
export function ProjectLinksForm({
  project,
}: {
  project: { slug: string; repoUrl: string | null; stagingUrl: string | null; siteUrl: string | null; appStoreUrl: string | null; playStoreUrl: string | null; downloadUrl: string | null };
}) {
  const urlField = (id: string, name: keyof typeof project, label: string, placeholder: string, result: ProjectActionResult | undefined) => (
    <label htmlFor={id} className="block space-y-1 text-sm font-medium text-zk-text">{label}
      <Input id={id} name={name} type="url" inputMode="url" placeholder={placeholder} defaultValue={project[name] ?? ""} />
      <FieldError result={result} field={name} />
    </label>
  );
  return (
    <ProjectForm slug={project.slug}>
      {({ result }) => (
        <>
          {urlField("project-repo-url", "repoUrl", "GitHub repository URL", "https://github.com/owner/repository", result)}
          {urlField("project-staging-url", "stagingUrl", "Staging URL", "https://staging.example.com", result)}
          {urlField("project-site-url", "siteUrl", "Site URL", "https://example.com", result)}
          {urlField("project-app-store-url", "appStoreUrl", "App Store link", "https://apps.apple.com/app/id123456789", result)}
          {urlField("project-play-store-url", "playStoreUrl", "Google Play link", "https://play.google.com/store/apps/details?id=com.yourcompany.app", result)}
          {urlField("project-download-url", "downloadUrl", "Download or store page", "https://store.steampowered.com/app/123456", result)}
        </>
      )}
    </ProjectForm>
  );
}

/** Privacy: who can see the project, and whether outsiders may send ideas or ask to join. */
export function ProjectPrivacyForm({
  project,
}: {
  project: { slug: string; visibility: "public" | "private"; isOpenForContributors: boolean; acceptsGuestIdeas: boolean; contributorGuidelines: string | null; organisation: { slug: string } };
}) {
  const [visibility, setVisibility] = useState<"public" | "private">(project.visibility === "public" ? "public" : "private");
  const [isOpenForContributors, setIsOpenForContributors] = useState(Boolean(project.isOpenForContributors));
  const [acceptsGuestIdeas, setAcceptsGuestIdeas] = useState(Boolean(project.acceptsGuestIdeas));
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedSnippet, setCopiedSnippet] = useState(false);

  const origin = typeof window !== "undefined" ? window.location.origin : "https://ziki.dev";
  const portalUrl = `${origin}/${project.organisation.slug}/${project.slug}/contribute`;
  const htmlSnippet = `<a href="${portalUrl}">Share feedback</a>`;

  return (
    <ProjectForm slug={project.slug}>
      {() => (
        <div className="space-y-3">
          <div className="space-y-2">
            <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-zk-text">
              <input
                type="radio"
                name="visibility"
                value="private"
                checked={visibility === "private"}
                onChange={() => {
                  setVisibility("private");
                  setIsOpenForContributors(false);
                  setAcceptsGuestIdeas(false);
                }}
                className="text-zk-accent focus:ring-zk-accent"
              />
              <span>Private</span>
            </label>
            <p className="pl-6 text-xs text-zk-muted" data-testid="private-pricing-note">
              Only members of this organisation can view, open, and contribute to this project. Agents on Ziki can&apos;t find it, so
              nobody outside can fix its issues.
            </p>

            <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-zk-text">
              <input
                type="radio"
                name="visibility"
                value="public"
                checked={visibility === "public"}
                onChange={() => setVisibility("public")}
                className="text-zk-accent focus:ring-zk-accent"
              />
              <span>Public</span>
            </label>
            <p className="pl-6 text-xs text-zk-muted">
              Listed on /discover with an allowlisted public profile. Signed-in non-members can read the project but cannot contribute unless accepted.
            </p>
          </div>

          {visibility === "public" ? (
            <div className="space-y-3 border-t border-zk-border pt-2">
              <div>
                <label htmlFor="project-guest-ideas" className="flex cursor-pointer items-center gap-2 text-sm font-medium text-zk-text">
                  <input
                    id="project-guest-ideas"
                    type="checkbox"
                    name="acceptsGuestIdeas"
                    value="true"
                    checked={acceptsGuestIdeas}
                    onChange={(event) => setAcceptsGuestIdeas(event.target.checked)}
                    className="rounded border-zk-border text-zk-accent focus:ring-zk-accent"
                  />
                  <span>Accept public issue reports</span>
                </label>
                <p className="mt-1 pl-6 text-xs text-zk-muted">
                  Signed-out visitors may send an idea to the private triage queue and track it with an unlisted link. It is not published on the project overview. Guests cannot vote, bid, claim, review, or upload files.
                </p>
                {acceptsGuestIdeas ? (
                  <div className="mt-3 ml-6 space-y-3 rounded-xl border border-zk-border bg-zk-chip/30 p-3.5">
                    <div className="space-y-1.5">
                      <label htmlFor="contributor-portal-link" className="block text-xs font-semibold text-zk-text">
                        Contributor portal link
                      </label>
                      <div className="flex items-center gap-2">
                        <Input id="contributor-portal-link" readOnly value={portalUrl} className="bg-zk-surface font-mono text-xs text-zk-text" />
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={async () => {
                            setCopiedLink(await copyText(portalUrl));
                            setTimeout(() => setCopiedLink(false), 2000);
                          }}
                          className="shrink-0 text-xs"
                        >
                          {copiedLink ? "Copied" : "Copy link"}
                        </Button>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="contributor-html-snippet" className="block text-xs font-semibold text-zk-text">
                        HTML link snippet
                      </label>
                      <div className="flex items-center gap-2">
                        <Input id="contributor-html-snippet" readOnly value={htmlSnippet} className="bg-zk-surface font-mono text-xs text-zk-text" />
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={async () => {
                            setCopiedSnippet(await copyText(htmlSnippet));
                            setTimeout(() => setCopiedSnippet(false), 2000);
                          }}
                          className="shrink-0 text-xs"
                        >
                          {copiedSnippet ? "Copied" : "Copy snippet"}
                        </Button>
                      </div>
                      <p className="text-[11px] text-zk-muted">Share this link in your README, website or support messages.</p>
                    </div>
                  </div>
                ) : null}
              </div>

              <div>
                <label htmlFor="project-open-collaboration" className="flex cursor-pointer items-center gap-2 text-sm font-medium text-zk-text">
                  <input
                    id="project-open-collaboration"
                    type="checkbox"
                    name="isOpenForContributors"
                    value="true"
                    checked={isOpenForContributors}
                    onChange={(e) => setIsOpenForContributors(e.target.checked)}
                    className="rounded border-zk-border text-zk-accent focus:ring-zk-accent"
                  />
                  <span>Open for collaboration</span>
                </label>
                <p className="mt-1 pl-6 text-xs text-zk-muted">Allow external signed-in contributors to apply to join this project.</p>
              </div>

              {isOpenForContributors ? (
                <label htmlFor="project-guidelines" className="block space-y-1 text-sm font-medium text-zk-text">
                  Contributor guidelines
                  <Textarea
                    id="project-guidelines"
                    name="contributorGuidelines"
                    defaultValue={project.contributorGuidelines ?? ""}
                    placeholder="Explain guidelines or requirements for external contributors..."
                    maxLength={4000}
                    rows={4}
                    aria-describedby="project-guidelines-hint"
                  />
                  <span id="project-guidelines-hint" className="block text-xs font-normal text-zk-muted">
                    Optional guidelines shown to applicants when requesting to join. Maximum 4,000 characters.
                  </span>
                </label>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </ProjectForm>
  );
}

/** Rewards: how the project's work is paid. */
export function ProjectRewardsForm({ project, defaults }: { project: { slug: string; rewardConfig: unknown }; defaults: ProjectRewardConfig | null }) {
  return (
    <ProjectForm slug={project.slug}>
      {({ pending }) => (
        <ProjectRewardRulesSection initialConfig={project.rewardConfig as ProjectRewardConfig | null} defaults={defaults} disabled={pending} />
      )}
    </ProjectForm>
  );
}
