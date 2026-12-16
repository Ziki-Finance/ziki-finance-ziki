import { prisma } from "@/lib/prisma";
import { SETTINGS_CARD, settingsProject } from "../_parts/settings-project";
import { LinearProjectMappingCard } from "@/components/linear-project-mapping-card";
import { isLinearOAuthConfigured, isLocalLinearApiKeyEnabled } from "@/lib/linear/oauth";

export const metadata = { title: "Integrations" };

/**
 * Settings › Integrations (#linear-integration): connect the organisation's
 * Linear workspace (or jump straight to mapping if already connected) and map
 * this project to a Linear team (and optional Linear project).
 */
export default async function ProjectIntegrationsSettingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ org: string; project: string }>;
  searchParams: Promise<{ linear?: string }>;
}) {
  const { org, project: slug } = await params;
  const { project, organisationId } = await settingsProject(org, slug);
  const { linear } = await searchParams;

  const [linearConnection, linearMapping] = await Promise.all([
    prisma.linearConnection.findUnique({
      where: { organisationId },
      select: { id: true, linearOrgName: true, linearOrgUrlKey: true },
    }),
    prisma.linearProjectMapping.findUnique({
      where: { projectId: project.id },
      select: {
        id: true,
        linearTeamId: true,
        linearTeamKey: true,
        linearTeamName: true,
        linearProjectId: true,
        linearProjectName: true,
        syncEnabled: true,
        syncComments: true,
        lastReconciledAt: true,
        lastSyncError: true,
      },
    }),
  ]);

  return (
    <div className="flex flex-col gap-4">
      {linear === "error" ? (
        <p role="alert" className="rounded-xl bg-zk-warn-bg p-3 text-sm text-zk-warn-fg">
          Linear setup could not be completed. Try connecting again.
        </p>
      ) : null}
      {linear === "connected" ? (
        <p role="status" className="rounded-xl bg-zk-ok-bg p-3 text-sm text-zk-ok-fg">
          Linear workspace connected. Choose a Linear team below to map this project.
        </p>
      ) : null}
      {linear === "unavailable" ? (
        <p role="alert" className="rounded-xl bg-zk-warn-bg p-3 text-sm text-zk-warn-fg">
          Linear OAuth is not configured on this server (LINEAR_CLIENT_ID / LINEAR_CLIENT_SECRET).
        </p>
      ) : null}
      {linear === "already_connected" ? (
        <p role="alert" className="rounded-xl bg-zk-warn-bg p-3 text-sm text-zk-warn-fg">
          That Linear workspace is already connected to another Ziki organisation.
        </p>
      ) : null}
      {linear === "cancelled" ? (
        <p role="status" className="rounded-xl border border-zk-border bg-zk-surface p-3 text-sm text-zk-text2">
          Linear connection was cancelled.
        </p>
      ) : null}

      <section className={SETTINGS_CARD} aria-labelledby="linear-project-heading">
        <div className="flex flex-col gap-1">
          <h2 id="linear-project-heading" className="m-0 text-lg font-bold text-zk-text">
            Linear
          </h2>
          <span className="text-[13px] text-zk-muted">
            Sync issues between this project and a Linear team (and optionally a Linear project).
          </span>
        </div>
        <LinearProjectMappingCard
          organisationId={organisationId}
          orgSlug={project.organisation.slug}
          projectId={project.id}
          projectSlug={project.slug}
          oauthConfigured={isLinearOAuthConfigured()}
          allowLocalApiKey={isLocalLinearApiKeyEnabled()}
          connection={linearConnection}
          initialMapping={
            linearMapping
              ? {
                  ...linearMapping,
                  lastReconciledAt: linearMapping.lastReconciledAt?.toISOString() ?? null,
                }
              : null
          }
        />
      </section>
    </div>
  );
}
