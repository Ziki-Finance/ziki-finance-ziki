import { prisma } from "@/lib/prisma";
import { SETTINGS_CARD, settingsProject } from "../_parts/settings-project";
import { LinearProjectMappingCard } from "@/components/linear-project-mapping-card";
import { isLinearOAuthConfigured, isLocalLinearApiKeyEnabled } from "@/lib/linear/oauth";

export const metadata = { title: "Integrations" };

const LINEAR_NOTICES: Record<string, { tone: "ok" | "warn" | "neutral"; text: string }> = {
  connected: { tone: "ok", text: "Linear connected." },
  cancelled: { tone: "neutral", text: "Connection cancelled." },
  unavailable: { tone: "warn", text: "Linear OAuth is not configured." },
  already_connected: { tone: "warn", text: "This Linear workspace is already connected to another organisation." },
  error: { tone: "warn", text: "Could not complete Linear setup. Try again." },
};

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
  const banner = linear ? LINEAR_NOTICES[linear] : undefined;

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
      {banner ? (
        <p
          role={banner.tone === "warn" ? "alert" : "status"}
          className={
            banner.tone === "ok"
              ? "rounded-xl bg-zk-ok-bg px-3 py-2 text-xs text-zk-ok-fg"
              : banner.tone === "warn"
                ? "rounded-xl bg-zk-warn-bg px-3 py-2 text-xs text-zk-warn-fg"
                : "rounded-xl border border-zk-border bg-zk-surface px-3 py-2 text-xs text-zk-text2"
          }
        >
          {banner.text}
        </p>
      ) : null}

      <section className={SETTINGS_CARD} aria-labelledby="linear-project-heading">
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
