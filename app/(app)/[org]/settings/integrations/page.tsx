import type { Metadata } from "next";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { loadOrg } from "../org-context";
import { OrgPageHeader, ReadOnlyNote, oneParam, orgCard, orgListCard, orgListHeading } from "../org-ui";
import { LinearOrgConnectionCard } from "@/components/linear-org-connection-card";
import { isLinearOAuthConfigured, isLocalLinearApiKeyEnabled } from "@/lib/linear/oauth";

export const metadata: Metadata = { title: "Integrations" };

const LINEAR_NOTICES: Record<string, { tone: "ok" | "warn" | "neutral"; text: string }> = {
  connected: { tone: "ok", text: "Linear workspace connected. Map projects below to start syncing issues." },
  cancelled: { tone: "neutral", text: "Linear connection was cancelled." },
  unavailable: {
    tone: "warn",
    text: "Linear OAuth is not configured on this server (LINEAR_CLIENT_ID / LINEAR_CLIENT_SECRET).",
  },
  already_connected: {
    tone: "warn",
    text: "That Linear workspace is already connected to another Ziki organisation.",
  },
  error: { tone: "warn", text: "Linear setup could not be completed. Try connecting again." },
};

export default async function OrgIntegrationsPage({
  searchParams,
}: {
  searchParams: Promise<{ linear?: string | string[] }>;
}) {
  const { org } = await loadOrg();
  if (!org) return null;

  const params = await searchParams;
  const linearStatus = oneParam(params.linear);
  const banner = linearStatus ? LINEAR_NOTICES[linearStatus] : undefined;

  const [connection, projects] = await Promise.all([
    prisma.linearConnection.findUnique({
      where: { organisationId: org.id },
      select: {
        id: true,
        linearOrgId: true,
        linearOrgName: true,
        linearOrgUrlKey: true,
        authType: true,
        enabled: true,
        lastError: true,
        lastErrorAt: true,
        connectedBy: { select: { name: true } },
      },
    }),
    prisma.project.findMany({
      where: { organisationId: org.id, archivedAt: null },
      orderBy: [{ name: "asc" }],
      select: {
        id: true,
        slug: true,
        name: true,
        linearMapping: {
          select: {
            linearTeamKey: true,
            linearTeamName: true,
            linearProjectName: true,
            syncEnabled: true,
          },
        },
      },
    }),
  ]);

  const returnTo = `/${encodeURIComponent(org.slug)}/settings/integrations`;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <OrgPageHeader title="Integrations">
        Connect external issue trackers like Linear to {org.name}, then map each Ziki project to a team.
      </OrgPageHeader>

      {banner ? (
        <p
          role={banner.tone === "warn" ? "alert" : "status"}
          className={
            banner.tone === "ok"
              ? "rounded-xl border border-zk-border bg-zk-ok-bg px-3 py-2 text-sm text-zk-ok-fg"
              : banner.tone === "warn"
                ? "rounded-xl bg-zk-warn-bg px-3 py-2 text-sm text-zk-warn-fg"
                : "rounded-xl border border-zk-border bg-zk-surface px-3 py-2 text-sm text-zk-text2"
          }
        >
          {banner.text}
        </p>
      ) : null}

      {org.admin ? null : (
        <ReadOnlyNote>Only organisation owners and admins can connect or manage integrations.</ReadOnlyNote>
      )}

      <section aria-labelledby="linear-heading" className={orgCard}>
        <div className="mb-3 space-y-1">
          <h3 id="linear-heading" className="text-base font-semibold text-zk-text">
            Linear
          </h3>
          <p className="text-xs text-zk-muted">
            Bidirectional sync for issues between Linear and Ziki projects.
          </p>
        </div>

        <LinearOrgConnectionCard
          organisationId={org.id}
          orgSlug={org.slug}
          returnTo={returnTo}
          canManage={org.admin}
          oauthConfigured={isLinearOAuthConfigured()}
          allowLocalApiKey={isLocalLinearApiKeyEnabled()}
          connection={
            connection
              ? {
                  id: connection.id,
                  linearOrgId: connection.linearOrgId,
                  linearOrgName: connection.linearOrgName,
                  linearOrgUrlKey: connection.linearOrgUrlKey,
                  authType: connection.authType,
                  connectedByName: connection.connectedBy?.name ?? null,
                  enabled: connection.enabled,
                  lastError: connection.lastError,
                  lastErrorAt: connection.lastErrorAt?.toISOString() ?? null,
                }
              : null
          }
        />
      </section>

      {connection ? (
        <section aria-labelledby="linear-projects-heading" className={orgListCard}>
          <h3 id="linear-projects-heading" className={orgListHeading}>
            Project mappings
          </h3>
          <ul className="divide-y divide-zk-border">
            {projects.length === 0 ? (
              <li className="px-4 py-6 text-sm text-zk-muted sm:px-6">
                No active projects in this organisation yet.
              </li>
            ) : (
              projects.map((project) => (
                <li
                  key={project.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-zk-text">{project.name}</p>
                    {project.linearMapping ? (
                      <p className="text-xs text-zk-muted">
                        {project.linearMapping.linearTeamName} ({project.linearMapping.linearTeamKey})
                        {project.linearMapping.linearProjectName
                          ? ` · ${project.linearMapping.linearProjectName}`
                          : " · All issues in team"}
                        {project.linearMapping.syncEnabled ? "" : " (Paused)"}
                      </p>
                    ) : (
                      <p className="text-xs text-zk-muted">Not mapped</p>
                    )}
                  </div>
                  {org.admin ? (
                    <Link
                      href={`/${encodeURIComponent(org.slug)}/${encodeURIComponent(project.slug)}/settings/integrations`}
                      className="text-sm font-semibold text-zk-accent hover:underline"
                    >
                      {project.linearMapping ? "Edit mapping" : "Map project"} →
                    </Link>
                  ) : null}
                </li>
              ))
            )}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
