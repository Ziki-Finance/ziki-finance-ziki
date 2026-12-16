"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { PRIMARY_ACTION } from "@/lib/ui-style";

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
  canManage: boolean;
  oauthConfigured: boolean;
  allowLocalApiKey: boolean;
  connection: LinearConnectionSummary | null;
};

export function LinearOrgConnectionCard({
  organisationId,
  orgSlug,
  returnTo,
  canManage,
  oauthConfigured,
  allowLocalApiKey,
  connection,
}: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showApiKeyForm, setShowApiKeyForm] = useState(false);
  const [apiKey, setApiKey] = useState("");

  const oauthStartHref = `/api/linear/oauth/start?org=${encodeURIComponent(orgSlug)}&returnTo=${encodeURIComponent(returnTo)}`;

  async function handleConnectApiKey(e: React.FormEvent) {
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
      const data = (await res.json().catch(() => ({}))) as { error?: string; connection?: { linearOrgName?: string } };
      if (!res.ok) {
        setError(data.error ?? "Failed to connect Linear.");
        return;
      }
      setApiKey("");
      setShowApiKeyForm(false);
      setNotice(`Connected to Linear workspace "${data.connection?.linearOrgName ?? "Linear"}".`);
      router.refresh();
    } catch {
      setError("Network error while connecting Linear.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDisconnect() {
    if (!window.confirm("Disconnect Linear from this organisation? Existing Ziki issues will be kept, but project mappings will be removed.")) {
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/linear/connection?organisationId=${encodeURIComponent(organisationId)}`, {
        method: "DELETE",
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Failed to disconnect Linear.");
        return;
      }
      setNotice("Disconnected Linear from this organisation.");
      router.refresh();
    } catch {
      setError("Network error while disconnecting Linear.");
    } finally {
      setBusy(false);
    }
  }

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

      {connection ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <p className="text-sm font-semibold text-zk-text">
                Connected to <span className="font-bold">{connection.linearOrgName}</span>
                {connection.linearOrgUrlKey ? (
                  <span className="ml-1.5 font-mono text-xs font-normal text-zk-muted">
                    ({connection.linearOrgUrlKey})
                  </span>
                ) : null}
              </p>
              <p className="text-xs text-zk-muted">
                Connected via {connection.authType === "api_key" ? "Personal API Key (local)" : "OAuth 2.0"}
                {connection.connectedByName ? ` by ${connection.connectedByName}` : ""}.
              </p>
            </div>
            {canManage ? (
              <div className="flex flex-wrap items-center gap-2">
                {oauthConfigured ? (
                  <a
                    href={oauthStartHref}
                    className="inline-flex min-h-9 items-center rounded-control border border-zk-border bg-zk-surface px-3 text-sm font-semibold text-zk-text hover:bg-zk-chip"
                  >
                    Reconnect OAuth
                  </a>
                ) : null}
                <Button type="button" variant="danger" disabled={busy} onClick={handleDisconnect}>
                  {busy ? "Disconnecting..." : "Disconnect"}
                </Button>
              </div>
            ) : null}
          </div>

          {connection.lastError ? (
            <p role="alert" className="rounded-xl bg-zk-warn-bg px-3 py-2 text-xs text-zk-warn-fg">
              Last Linear error: {connection.lastError}
            </p>
          ) : null}

          <p className="rounded-xl border border-zk-border bg-zk-tint px-3 py-2 text-xs text-zk-text2">
            Workspace connection and project mapping are live. Automatic bidirectional issue and comment sync is rolling
            out next.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-zk-text2">
            Connect your organisation&apos;s Linear workspace once, then map individual Ziki projects to a Linear team
            (and optionally a Linear project).
          </p>
          <p className="rounded-xl border border-zk-border bg-zk-tint px-3 py-2 text-xs text-zk-text2">
            Workspace connection and project mapping are live for setup and testing. Automatic bidirectional issue and
            comment sync is rolling out next.
          </p>

          {canManage ? (
            <div className="flex flex-wrap items-center gap-3">
              {oauthConfigured ? (
                <a href={oauthStartHref} className={PRIMARY_ACTION}>
                  Connect Linear
                </a>
              ) : (
                <span className="rounded-xl bg-zk-warn-bg px-3 py-2 text-xs text-zk-warn-fg">
                  Linear OAuth is not configured yet (set LINEAR_CLIENT_ID and LINEAR_CLIENT_SECRET).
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
            </div>
          ) : (
            <p className="text-xs text-zk-muted">
              Only organisation owners and admins can connect or disconnect Linear.
            </p>
          )}

          {canManage && allowLocalApiKey && showApiKeyForm ? (
            <form onSubmit={handleConnectApiKey} className="space-y-2 rounded-xl border border-zk-border bg-zk-tint p-3">
              <label htmlFor="linear-local-api-key" className="block text-xs font-semibold text-zk-text">
                Linear Personal API Key (local development only)
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  id="linear-local-api-key"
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
              <p className="text-[11px] text-zk-muted">
                This option is automatically hidden and disabled in production.
              </p>
            </form>
          ) : null}
        </div>
      )}
    </div>
  );
}
