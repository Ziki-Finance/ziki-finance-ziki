"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { FIELD_CONTROL, PRIMARY_ACTION } from "@/lib/ui-style";

export type LinearConnectionSummary = {
  id: string;
  linearOrgId: string;
  linearOrgName: string;
  linearOrgUrlKey: string | null;
  authType: "oauth" | "api_key";
  connectedByName: string | null;
  enabled: boolean;
  lastError: string | null;
  lastErrorAt: string | null;
};

type Props = {
  organisationId: string;
  orgSlug: string;
  returnTo: string;
  configureHref: string;
  canManage: boolean;
  oauthConfigured: boolean;
  allowLocalApiKey: boolean;
  connection: LinearConnectionSummary | null;
};

export function LinearOrgConnectionCard({
  organisationId,
  orgSlug,
  returnTo,
  configureHref,
  canManage,
  oauthConfigured,
  allowLocalApiKey,
  connection,
}: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showApiKeyForm, setShowApiKeyForm] = useState(false);
  const [apiKey, setApiKey] = useState("");

  const oauthStartHref = `/api/linear/oauth/start?org=${encodeURIComponent(orgSlug)}&returnTo=${encodeURIComponent(returnTo)}`;
  const needsReconnect = Boolean(connection && (!connection.enabled || connection.lastError));

  async function handleConnectApiKey(e: React.FormEvent) {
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
      router.refresh();
    } catch {
      setError("Network error while connecting Linear.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDisconnect() {
    if (!window.confirm("Disconnect Linear from this organisation? Existing Ziki issues will be kept.")) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/linear/connection?organisationId=${encodeURIComponent(organisationId)}`, {
        method: "DELETE",
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Failed to disconnect Linear.");
        return;
      }
      router.refresh();
    } catch {
      setError("Network error while disconnecting Linear.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-2">
            <h3 id="linear-heading" className="m-0 text-base font-bold text-zk-text">
              Linear
            </h3>
            {connection ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-zk-ok-bg px-2 py-0.5 text-xs font-medium text-zk-ok-fg">
                <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
                {connection.linearOrgName}
              </span>
            ) : null}
          </div>
          <p className="m-0 text-xs text-zk-muted">Sync issues between Ziki and Linear.</p>
        </div>

        {canManage ? (
          connection ? (
            <div className="flex flex-wrap items-center gap-2">
              {needsReconnect && oauthConfigured ? (
                <a
                  href={oauthStartHref}
                  className="inline-flex min-h-9 items-center rounded-control border border-zk-border bg-zk-surface px-3 text-sm font-semibold text-zk-text hover:bg-zk-chip"
                >
                  Reconnect
                </a>
              ) : null}
              <Button type="button" variant="danger-secondary" disabled={busy} onClick={handleDisconnect}>
                {busy ? "Disconnecting..." : "Disconnect"}
              </Button>
              <Link
                href={configureHref}
                aria-label="Configure in project settings"
                title="Configure in project settings"
                className="inline-flex h-9 w-9 items-center justify-center rounded-control border border-zk-border bg-zk-surface text-zk-text2 transition hover:bg-zk-chip hover:text-zk-text"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-2.82 1.17V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-2.9-1.18l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 3.17 14H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.18-2.9l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 10 3.17V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 2.82 1.18l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 20.83 10H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                </svg>
              </Link>
            </div>
          ) : (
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
          )
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="rounded-xl border border-zk-bad-bd bg-zk-bad-bg px-3 py-2 text-sm text-zk-bad-fg">
          {error}
        </p>
      ) : null}

      {connection?.lastError ? (
        <p role="alert" className="rounded-xl bg-zk-warn-bg px-3 py-2 text-sm text-zk-warn-fg">
          {connection.lastError}
        </p>
      ) : null}

      {canManage && !connection && allowLocalApiKey && showApiKeyForm ? (
        <form onSubmit={handleConnectApiKey} className="flex flex-wrap items-center gap-2 pt-1">
          <label htmlFor="linear-local-api-key" className="sr-only">
            Linear Personal API Key
          </label>
          <input
            id="linear-local-api-key"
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
