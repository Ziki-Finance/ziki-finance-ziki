"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { PRIMARY_ACTION } from "@/lib/ui-style";
import type { LinearTeamOption } from "@/lib/linear/client";

export type LinearProjectMappingSummary = {
  id: string;
  linearTeamId: string;
  linearTeamKey: string;
  linearTeamName: string;
  linearProjectId: string | null;
  linearProjectName: string | null;
  syncEnabled: boolean;
  syncComments: boolean;
  lastReconciledAt: string | null;
  lastSyncError: string | null;
};

type Props = {
  organisationId: string;
  orgSlug: string;
  projectId: string;
  projectSlug: string;
  oauthConfigured: boolean;
  allowLocalApiKey: boolean;
  connection: {
    id: string;
    linearOrgName: string;
    linearOrgUrlKey: string | null;
  } | null;
  initialMapping: LinearProjectMappingSummary | null;
};

export function LinearProjectMappingCard({
  organisationId,
  orgSlug,
  projectId,
  projectSlug,
  oauthConfigured,
  allowLocalApiKey,
  connection,
  initialMapping,
}: Props) {
  const router = useRouter();
  const returnTo = `/${encodeURIComponent(orgSlug)}/${encodeURIComponent(projectSlug)}/settings/integrations`;
  const oauthStartHref = `/api/linear/oauth/start?org=${encodeURIComponent(orgSlug)}&returnTo=${encodeURIComponent(returnTo)}`;
  const orgIntegrationsHref = `/${encodeURIComponent(orgSlug)}/settings/integrations`;

  const [teams, setTeams] = useState<LinearTeamOption[]>([]);
  const [loadingResources, setLoadingResources] = useState(Boolean(connection));
  const [resourceError, setResourceError] = useState<string | null>(null);

  const [selectedTeamId, setSelectedTeamId] = useState(initialMapping?.linearTeamId ?? "");
  const [selectedProjectId, setSelectedProjectId] = useState(initialMapping?.linearProjectId ?? "");
  const [syncEnabled, setSyncEnabled] = useState(initialMapping?.syncEnabled ?? true);
  const [syncComments, setSyncComments] = useState(initialMapping?.syncComments ?? true);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Local-only API key state when org isn't connected yet
  const [showApiKeyForm, setShowApiKeyForm] = useState(false);
  const [apiKey, setApiKey] = useState("");

  useEffect(() => {
    if (!connection) return;
    let cancelled = false;

    fetch(`/api/linear/resources?organisationId=${encodeURIComponent(organisationId)}`)
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as {
          teams?: LinearTeamOption[];
          error?: string;
        };
        if (cancelled) return;
        if (!res.ok) {
          setResourceError(data.error ?? "Could not load Linear teams.");
          setLoadingResources(false);
          return;
        }
        const loadedTeams = data.teams ?? [];
        setTeams(loadedTeams);
        setResourceError(null);
        setLoadingResources(false);
      })
      .catch(() => {
        if (cancelled) return;
        setResourceError("Network error while loading Linear teams.");
        setLoadingResources(false);
      });

    return () => {
      cancelled = true;
    };
  }, [connection, organisationId]);

  const selectedTeam = teams.find((t) => t.id === selectedTeamId) ?? null;
  const availableProjects = selectedTeam?.projects ?? [];

  async function handleLocalApiKeyConnect(e: React.FormEvent) {
    e.preventDefault();
    if (!apiKey.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/linear/connect-api-key", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ organisationId, apiKey: apiKey.trim() }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Failed to connect Linear.");
        return;
      }
      setApiKey("");
      setShowApiKeyForm(false);
      setLoadingResources(true);
      setNotice("Connected Linear workspace. Choose a team below to map this project.");
      router.refresh();
    } catch {
      setError("Network error while connecting Linear.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveMapping(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedTeam) {
      setError("Select a Linear team first.");
      return;
    }
    const chosenLinearProject = selectedProjectId
      ? availableProjects.find((p) => p.id === selectedProjectId) ?? null
      : null;

    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/linear/project-mapping", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId,
          linearTeamId: selectedTeam.id,
          linearTeamKey: selectedTeam.key,
          linearTeamName: selectedTeam.name,
          linearProjectId: chosenLinearProject?.id ?? null,
          linearProjectName: chosenLinearProject?.name ?? null,
          syncEnabled,
          syncComments,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Failed to save Linear mapping.");
        return;
      }
      setNotice("Linear project mapping saved.");
      router.refresh();
    } catch {
      setError("Network error while saving Linear mapping.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveMapping() {
    if (!window.confirm("Remove Linear mapping from this project? Existing Ziki issues will not be deleted.")) {
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/linear/project-mapping?projectId=${encodeURIComponent(projectId)}`, {
        method: "DELETE",
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Failed to remove Linear mapping.");
        return;
      }
      setSelectedTeamId("");
      setSelectedProjectId("");
      setNotice("Linear mapping removed.");
      router.refresh();
    } catch {
      setError("Network error while removing Linear mapping.");
    } finally {
      setBusy(false);
    }
  }

  if (!connection) {
    return (
      <div className="space-y-4">
        {error ? (
          <p role="alert" className="rounded-xl border border-zk-bad-bd bg-zk-bad-bg px-3 py-2 text-sm text-zk-bad-fg">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p role="status" className="rounded-xl border border-zk-border bg-zk-ok-bg px-3 py-2 text-sm text-zk-ok-fg">
            {notice}
          </p>
        ) : null}

        <p className="m-0 text-sm text-zk-text2">
          Connect your organisation&apos;s Linear workspace first. You&apos;ll be brought right back here to choose
          which Linear team (and optional Linear project) syncs with this project.
        </p>

        <div className="flex flex-wrap items-center gap-3">
          {oauthConfigured ? (
            <a href={oauthStartHref} className={PRIMARY_ACTION}>
              Connect Linear
            </a>
          ) : (
            <span className="rounded-xl bg-zk-warn-bg px-3 py-2 text-xs text-zk-warn-fg">
              Linear OAuth is not configured (set LINEAR_CLIENT_ID and LINEAR_CLIENT_SECRET).
            </span>
          )}

          {allowLocalApiKey ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() => setShowApiKeyForm((prev) => !prev)}
            >
              {showApiKeyForm ? "Hide local API key" : "Use Personal API Key (local only)"}
            </Button>
          ) : null}

          <Link href={orgIntegrationsHref} className="text-sm font-semibold text-zk-accent hover:underline">
            Organisation integrations →
          </Link>
        </div>

        {allowLocalApiKey && showApiKeyForm ? (
          <form onSubmit={handleLocalApiKeyConnect} className="space-y-2 rounded-xl border border-zk-border bg-zk-tint p-3">
            <label htmlFor="project-linear-local-key" className="block text-xs font-semibold text-zk-text">
              Linear Personal API Key (local development only)
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                id="project-linear-local-key"
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="lin_api_..."
                required
                className="min-w-0 flex-1 rounded-xl border border-zk-border bg-zk-surface px-3 py-1.5 font-mono text-sm text-zk-text"
              />
              <Button type="submit" disabled={busy || !apiKey.trim()}>
                {busy ? "Connecting..." : "Connect key"}
              </Button>
            </div>
          </form>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zk-border bg-zk-tint px-3 py-2 text-sm">
        <span className="text-zk-text">
          Connected workspace: <strong>{connection.linearOrgName}</strong>
        </span>
        <Link href={orgIntegrationsHref} className="text-xs font-semibold text-zk-accent hover:underline">
          Manage organisation connection →
        </Link>
      </div>

      {error ? (
        <p role="alert" className="rounded-xl border border-zk-bad-bd bg-zk-bad-bg px-3 py-2 text-sm text-zk-bad-fg">
          {error}
        </p>
      ) : null}
      {resourceError ? (
        <p role="alert" className="rounded-xl bg-zk-warn-bg px-3 py-2 text-sm text-zk-warn-fg">
          {resourceError}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="rounded-xl border border-zk-border bg-zk-ok-bg px-3 py-2 text-sm text-zk-ok-fg">
          {notice}
        </p>
      ) : null}

      {loadingResources ? (
        <p className="text-sm text-zk-muted">Loading teams and projects from Linear…</p>
      ) : (
        <form onSubmit={handleSaveMapping} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="linear-team-select" className="block text-sm font-semibold text-zk-text">
                Linear Team <span className="text-zk-bad-fg">*</span>
              </label>
              <select
                id="linear-team-select"
                value={selectedTeamId}
                onChange={(e) => {
                  setSelectedTeamId(e.target.value);
                  setSelectedProjectId("");
                }}
                required
                className="w-full rounded-xl border border-zk-border bg-zk-surface px-3 py-2 text-sm text-zk-text"
              >
                <option value="">Select a Linear team…</option>
                {teams.map((team) => (
                  <option key={team.id} value={team.id}>
                    {team.name} ({team.key})
                  </option>
                ))}
              </select>
              <p className="text-xs text-zk-muted">
                Every issue synced from Ziki to Linear is created in this team.
              </p>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="linear-project-select" className="block text-sm font-semibold text-zk-text">
                Linear Project <span className="font-normal text-zk-muted">(optional)</span>
              </label>
              <select
                id="linear-project-select"
                value={selectedProjectId}
                onChange={(e) => setSelectedProjectId(e.target.value)}
                disabled={!selectedTeam}
                className="w-full rounded-xl border border-zk-border bg-zk-surface px-3 py-2 text-sm text-zk-text disabled:opacity-60"
              >
                <option value="">All issues in this team</option>
                {availableProjects.map((proj) => (
                  <option key={proj.id} value={proj.id}>
                    {proj.name}
                  </option>
                ))}
              </select>
              <p className="text-xs text-zk-muted">
                Leave blank to sync all issues in the team, or pick a project to narrow sync scope.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-6">
            <label className="inline-flex items-center gap-2 text-sm text-zk-text">
              <input
                type="checkbox"
                checked={syncEnabled}
                onChange={(e) => setSyncEnabled(e.target.checked)}
                className="h-4 w-4 rounded border-zk-border"
              />
              Enable bidirectional issue sync
            </label>
            <label className="inline-flex items-center gap-2 text-sm text-zk-text">
              <input
                type="checkbox"
                checked={syncComments}
                onChange={(e) => setSyncComments(e.target.checked)}
                className="h-4 w-4 rounded border-zk-border"
              />
              Sync comments
            </label>
          </div>

          <p className="rounded-xl border border-zk-border bg-zk-tint px-3 py-2 text-xs text-zk-text2">
            Connection and team/project mapping are live now. Automatic issue and comment sync will activate
            automatically once sync rollout completes.
          </p>

          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={busy || !selectedTeamId}>
              {busy ? "Saving..." : initialMapping ? "Update mapping" : "Save mapping"}
            </Button>
            {initialMapping ? (
              <Button type="button" variant="danger" disabled={busy} onClick={handleRemoveMapping}>
                Remove mapping
              </Button>
            ) : null}
          </div>
        </form>
      )}
    </div>
  );
}
