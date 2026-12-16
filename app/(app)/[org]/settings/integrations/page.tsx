import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { loadOrg } from "../org-context";
import { OrgPageHeader, ReadOnlyNote, oneParam, orgCard } from "../org-ui";
import { LinearOrgConnectionCard } from "@/components/linear-org-connection-card";
import { isLinearOAuthConfigured, isLocalLinearApiKeyEnabled } from "@/lib/linear/oauth";

export const metadata: Metadata = { title: "Integrations" };

const LINEAR_NOTICES: Record<string, { tone: "ok" | "warn" | "neutral"; text: string }> = {
  connected: { tone: "ok", text: "Linear connected." },
  cancelled: { tone: "neutral", text: "Connection cancelled." },
  unavailable: { tone: "warn", text: "Linear OAuth is not configured." },
  already_connected: { tone: "warn", text: "This Linear workspace is already connected to another organisation." },
  error: { tone: "warn", text: "Could not complete Linear setup. Try again." },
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

  const [connection, activeProjects] = await Promise.all([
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
      select: { slug: true },
      orderBy: [{ createdAt: "asc" }],
      take: 2,
    }),
  ]);

  const returnTo = `/${encodeURIComponent(org.slug)}/settings/integrations`;
  const configureHref =
    activeProjects.length === 1
      ? `/${encodeURIComponent(org.slug)}/${encodeURIComponent(activeProjects[0].slug)}/settings/integrations`
      : `/${encodeURIComponent(org.slug)}/settings/projects`;

  return (
    <div className="space-y-6">
      <OrgPageHeader title="Integrations">Connected tools for {org.name}.</OrgPageHeader>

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
        <ReadOnlyNote>Only organisation owners and admins can manage integrations.</ReadOnlyNote>
      )}

      <section aria-labelledby="linear-heading" className={orgCard}>
        <LinearOrgConnectionCard
          organisationId={org.id}
          orgSlug={org.slug}
          returnTo={returnTo}
          configureHref={configureHref}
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
    </div>
  );
}
