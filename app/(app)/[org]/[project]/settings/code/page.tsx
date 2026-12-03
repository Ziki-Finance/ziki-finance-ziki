import Link from "next/link";
import { PRIMARY_ACTION } from "@/lib/ui-style";
import { settingsPath } from "@/lib/project-paths";
import { repositoryAccessForSettings } from "@/lib/github/settings-access";
import { ProjectRepositoriesManager } from "../_parts/repositories-manager";
import { RepositoryAccessPanel } from "../_parts/repository-access";
import { ProjectLinksForm } from "../_parts/settings-form";
import { prisma } from "@/lib/prisma";
import { previewSettingsValues } from "@/lib/validations/preview-settings";
import { PreviewSettingsForm } from "../_parts/preview-settings-form";
import { SETTINGS_CARD, settingsProject } from "../_parts/settings-project";

export const metadata = { title: "Code" };

/**
 * Settings › Code (#project-settings): where the code lives and runs (the main repository, staging, the live site and
 * store pages), the GitHub App installation, the project's other repositories, and pull request previews.
 */
export default async function CodeSettingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ org: string; project: string }>;
  searchParams: Promise<{ github?: string }>;
}) {
  const { org, project: slug } = await params;
  const { project, ref } = await settingsProject(org, slug);
  const { github } = await searchParams;
  const [repositoryAccess, preview] = await Promise.all([
    repositoryAccessForSettings(project),
    prisma.projectPreviewSettings.findUnique({ where: { projectId: project.id } }),
  ]);
  const connectHref = settingsPath(ref, "code/connect");
  return (
    <div className="flex flex-col gap-4">
      <Link href="/projects/readiness" className="self-start text-sm font-semibold text-zk-accent underline">Check repository readiness for this organisation</Link>
      {github === "error" ? <p role="alert" className="rounded-xl bg-zk-warn-bg p-3 text-sm text-zk-warn-fg">GitHub setup could not be completed. Start the connection again from this page.</p> : null}
      {github === "connected" ? <p role="status" className="rounded-xl bg-zk-ok-bg p-3 text-sm text-zk-ok-fg">GitHub App installation connected.</p> : null}
      {github === "unavailable" ? <p role="alert" className="rounded-xl bg-zk-warn-bg p-3 text-sm text-zk-warn-fg">The GitHub App is not configured. Set GITHUB_APP_SLUG before connecting it.</p> : null}
      {github === "requested" ? <p role="status" className="rounded-xl bg-zk-warn-bg p-3 text-sm text-zk-warn-fg">GitHub App installation was requested and is waiting for organisation admin approval.</p> : null}
      {github === "cancelled" ? <p role="status" className="rounded-xl border border-zk-border bg-zk-surface p-3 text-sm text-zk-text2">GitHub App connection was cancelled.</p> : null}
      <section className={SETTINGS_CARD}>
        <div className="flex flex-col gap-1">
          <h2 className="m-0 text-lg font-bold text-zk-text">Links</h2>
          <span className="text-[13px] text-zk-muted">The main repository, staging, and where people use the project.</span>
        </div>
        <ProjectLinksForm project={project} />
      </section>
      <section className={SETTINGS_CARD}>
        <div className="flex flex-col gap-1">
          <h2 className="m-0 text-lg font-bold text-zk-text">GitHub App</h2>
          <span className="text-[13px] text-zk-muted">
            For the main repository, and the others in the same organisation. Installation ID: {project.githubInstallationId ?? "Not connected"}. No access token is stored.
          </span>
        </div>
        <a href={connectHref} className={`${PRIMARY_ACTION} self-start`}>
          {project.githubInstallationId ? "Change installation" : "Connect GitHub App"}
        </a>
        <RepositoryAccessPanel access={repositoryAccess} />
        <ProjectRepositoriesManager
          projectSlug={project.slug}
          repositories={project.repositories}
          projectConnected={Boolean(project.githubInstallationId)}
          connectHref={connectHref}
        />
      </section>
      <section className={SETTINGS_CARD} aria-labelledby="previews-heading">
        <div className="flex flex-col gap-1">
          <h2 id="previews-heading" className="m-0 text-lg font-bold text-zk-text">Previews</h2>
          <span className="text-[13px] text-zk-muted">
            Ziki builds each pull request of the main repository and links a working preview from its issue. For frontends
            that build to static files. Changes are audited.
          </span>
        </div>
        {!project.githubInstallationId ? (
          <p role="status" className="rounded-xl bg-zk-warn-bg p-3 text-sm text-zk-warn-fg">
            Private repositories need the GitHub App, so Ziki can fetch their code. Connect it above.
          </p>
        ) : null}
        <PreviewSettingsForm slug={project.slug} settings={previewSettingsValues(preview)} repoUrl={project.repoUrl} />
      </section>
    </div>
  );
}
