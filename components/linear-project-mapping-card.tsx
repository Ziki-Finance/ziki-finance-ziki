"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { FIELD_CONTROL, PRIMARY_ACTION } from "@/lib/ui-style";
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

const FORM_ID = "linear-project-mapping-form";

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

  const [editing, setEditing] = useState(!initialMapping);
  const [teams, setTeams] = useState<LinearTeamOption[]>([]);
  const [resourcesLoaded, setResourcesLoaded] = useState(false);
  const [loadingResources, setLoadingResources] = useState(Boolean(connection && !initialMapping));
  const [resourceError, setResourceError] = useState<string | null>(null);

  const [selectedTeamId, setSelectedTeamId] = useState(initialMapping?.linearTeamId ?? "");
  const [selectedProjectId, setSelectedProjectId] = useState(initialMapping?.linearProjectId ?? "");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [showApiKeyForm, setShowApiKeyForm] = useState(false);
  const [apiKey, setApiKey] = useState("");

  useEffect(() => {
    if (!connection || !editing || resourcesLoaded) return;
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
        setTeams(data.teams ?? []);
        setResourcesLoaded(true);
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
  }, [connection, editing, organisationId, resourcesLoaded]);

  const selectedTeam = teams.find((t) => t.id === selectedTeamId) ?? null;
  const availableProjects = selectedTeam?.projects ?? [];

  async function handleLocalApiKeyConnect(e: React.FormEvent) {
    e.preventDefault();
    if (!apiKey.trim()) return;
    setBusy(true);
    setError(null);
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
      setEditing(true);
      setResourcesLoaded(false);
      setLoadingResources(true);
      router.refresh();
    } catch {
      setError("Network error while connecting Linear.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveMapping(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedTeam) return;
    const chosenLinearProject = selectedProjectId
      ? availableProjects.find((p) => p.id === selectedProjectId) ?? null
      : null;

    setBusy(true);
    setError(null);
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
          syncEnabled: true,
          syncComments: true,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Failed to save mapping.");
        return;
      }
      setEditing(false);
      router.refresh();
    } catch {
      setError("Network error while saving mapping.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveMapping() {
    if (!window.confirm("Remove Linear mapping from this project?")) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/linear/project-mapping?projectId=${encodeURIComponent(projectId)}`, {
        method: "DELETE",
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Failed to remove mapping.");
        return;
      }
      setSelectedTeamId("");
      setSelectedProjectId("");
      setEditing(true);
      if (!resourcesLoaded) setLoadingResources(true);
      router.refresh();
    } catch {
      setError("Network error while removing mapping.");
    } finally {
      setBusy(false);
    }
  }

  function handleStartChange() {
    setError(null);
    setSelectedTeamId(initialMapping?.linearTeamId ?? "");
    setSelectedProjectId(initialMapping?.linearProjectId ?? "");
    if (!resourcesLoaded) setLoadingResources(true);
    setEditing(true);
  }

  function handleCancelChange() {
    setError(null);
    setSelectedTeamId(initialMapping?.linearTeamId ?? "");
    setSelectedProjectId(initialMapping?.linearProjectId ?? "");
    setEditing(false);
  }

  // State A: Organisation is not connected to Linear yet
  if (!connection) {
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <h2 id="linear-project-heading" className="m-0 text-base font-bold text-zk-text">
              Linear
            </h2>
            <p className="m-0 text-xs text-zk-muted">Sync issues between Ziki and Linear.</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {oauthConfigured ? (
              <a href={oauthStartHref} className={PRIMARY_ACTION}>
                Connect Linear
              </a>
            ) : (
              <span className="text-xs text-zk-muted">OAuth not configured</span>
            )}
            {allowLocalApiKey ? (
              <Button
                type="button"
                variant="ghost"
                onClick={() => setShowApiKeyForm((prev) => !prev)}
              >
                {showApiKeyForm ? "Cancel" : "API key"}
              </Button>
            ) : null}
          </div>
        </div>

        {error ? (
          <p role="alert" className="rounded-xl border border-zk-bad-bd bg-zk-bad-bg px-3 py-2 text-sm text-zk-bad-fg">
            {error}
          </p>
        ) : null}

        {allowLocalApiKey && showApiKeyForm ? (
          <form onSubmit={handleLocalApiKeyConnect} className="flex flex-wrap items-center gap-2 pt-1">
            <label htmlFor="project-linear-local-key" className="sr-only">
              Linear Personal API Key
            </label>
            <input
              id="project-linear-local-key"
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="lin_api_..."
              required
              className={`${FIELD_CONTROL} min-w-0 flex-1`}
            />
            <Button type="submit" disabled={busy || !apiKey.trim()}>
              {busy ? "Connecting..." : "Connect"}
            </Button>
          </form>
        ) : null}
      </div>
    );
  }

  // State B: Project is already mapped (locked-in summary row)
  if (initialMapping && !editing) {
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2">
              <h2 id="linear-project-heading" className="m-0 text-base font-bold text-zk-text">
                Linear
              </h2>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-zk-ok-bg px-2 py-0.5 text-xs font-medium text-zk-ok-fg">
                <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
                {connection.linearOrgName}
              </span>
            </div>
            <p className="m-0 text-xs text-zk-muted">
              {initialMapping.linearTeamName} ({initialMapping.linearTeamKey})
              {initialMapping.linearProjectName ? ` · ${initialMapping.linearProjectName}` : ""}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="secondary" disabled={busy} onClick={handleStartChange}>
              Change
            </Button>
            <Button type="button" variant="danger-secondary" disabled={busy} onClick={handleRemoveMapping}>
              {busy ? "Removing..." : "Remove"}
            </Button>
          </div>
        </div>

        {error ? (
          <p role="alert" className="rounded-xl border border-zk-bad-bd bg-zk-bad-bg px-3 py-2 text-sm text-zk-bad-fg">
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  // State C: Mapping for the first time, or editing an existing mapping
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-2">
            <h2 id="linear-project-heading" className="m-0 text-base font-bold text-zk-text">
              Linear
            </h2>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-zk-ok-bg px-2 py-0.5 text-xs font-medium text-zk-ok-fg">
              <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
              {connection.linearOrgName}
            </span>
          </div>
          <p className="m-0 text-xs text-zk-muted">Sync issues between Ziki and Linear.</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {initialMapping ? (
            <Button type="button" variant="secondary" disabled={busy} onClick={handleCancelChange}>
              Cancel
            </Button>
          ) : null}
          <Button type="submit" form={FORM_ID} disabled={busy || loadingResources || !selectedTeamId}>
            {busy ? "Saving..." : initialMapping ? "Save" : "Connect"}
          </Button>
        </div>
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

      {loadingResources ? (
        <p className="m-0 text-xs text-zk-muted">Loading teams…</p>
      ) : (
        <form
          id={FORM_ID}
          onSubmit={handleSaveMapping}
          className="grid gap-4 border-t border-zk-divider pt-4 sm:grid-cols-2 sm:gap-10"
        >
          <div className="space-y-1.5">
            <label htmlFor="linear-team-select" className="block text-sm font-medium text-zk-text">
              Team
            </label>
            <select
              id="linear-team-select"
              value={selectedTeamId}
              onChange={(e) => {
                setSelectedTeamId(e.target.value);
                setSelectedProjectId("");
              }}
              required
              className={`${FIELD_CONTROL} w-full py-1`}
            >
              <option value="">Select team…</option>
              {teams.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name} ({team.key})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="linear-project-select" className="block text-sm font-medium text-zk-text">
              Project <span className="font-normal text-zk-muted">(optional)</span>
            </label>
            <select
              id="linear-project-select"
              value={selectedProjectId}
              onChange={(e) => setSelectedProjectId(e.target.value)}
              disabled={!selectedTeam}
              className={`${FIELD_CONTROL} w-full disabled:opacity-60 py-1`}
            >
              <option value="">All team issues</option>
              {availableProjects.map((proj) => (
                <option key={proj.id} value={proj.id}>
                  {proj.name}
                </option>
              ))}
            </select>
          </div>
        </form>
      )}
    </div>
  );
}
