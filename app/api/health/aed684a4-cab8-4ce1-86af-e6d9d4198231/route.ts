import { createSign } from "node:crypto";
import { githubApiUrl } from "@/lib/github/client";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * TEMPORARY secrets check for the GitHub App (docs/plans/github-pull-request-sync.md, phase 1 step 0).
 * An unguessable address, linked from nowhere. It never shows a secret's value, only whether each is
 * right: set or missing, whether the App ID and private key sign in together, whether the App is
 * read-only (Ziki never writes to GitHub), and whether it is installed on emerjent/ziki.
 * Remove this file once the secrets are confirmed.
 */

const NAMES = ["GITHUB_APP_ID", "GITHUB_APP_PRIVATE_KEY", "GITHUB_APP_SLUG", "GITHUB_WEBHOOK_SECRET"] as const;
const REPO = { owner: "emerjent", name: "ziki" };

type Row = { check: string; ok: boolean | null; detail: string };

function appJwt(appId: string, privateKey: string): string {
  const now = Math.floor(Date.now() / 1000);
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const unsigned = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({ iat: now - 60, exp: now + 300, iss: appId })}`;
  return `${unsigned}.${createSign("RSA-SHA256").update(unsigned).sign(privateKey).toString("base64url")}`;
}

async function githubAsApp(jwt: string, path: string): Promise<{ status: number; body: Record<string, unknown> | null }> {
  try {
    const response = await fetch(`${githubApiUrl()}${path}`, {
      headers: { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "ziki-secrets-check", Authorization: `Bearer ${jwt}` },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    return { status: response.status, body: (await response.json().catch(() => null)) as Record<string, unknown> | null };
  } catch {
    return { status: 0, body: null };
  }
}

async function checks(): Promise<Row[]> {
  const rows: Row[] = NAMES.map((name) => ({
    check: name,
    ok: Boolean(process.env[name]?.trim()),
    detail: process.env[name]?.trim() ? "set" : "missing",
  }));

  const appId = process.env.GITHUB_APP_ID?.trim();
  const rawKey = process.env.GITHUB_APP_PRIVATE_KEY?.trim();
  if (!appId || !rawKey) {
    rows.push({ check: "App sign-in", ok: null, detail: "skipped: GITHUB_APP_ID and GITHUB_APP_PRIVATE_KEY are both needed" });
    return rows;
  }
  let jwt: string;
  try {
    jwt = appJwt(appId, rawKey.includes("\\n") ? rawKey.replace(/\\n/g, "\n") : rawKey);
  } catch {
    rows.push({ check: "App sign-in", ok: false, detail: "the private key isn't a valid PEM key" });
    return rows;
  }

  const app = await githubAsApp(jwt, "/app");
  if (app.status !== 200 || !app.body) {
    rows.push({ check: "App sign-in", ok: false, detail: `GitHub refused the App ID and key together (status ${app.status})` });
    return rows;
  }
  const slug = String(app.body.slug ?? "");
  rows.push({ check: "App sign-in", ok: true, detail: `signed in as ${String(app.body.name ?? slug)}, owned by ${String((app.body.owner as { login?: string } | null)?.login ?? "?")}` });

  const expectedSlug = process.env.GITHUB_APP_SLUG?.trim();
  rows.push({ check: "Slug matches", ok: expectedSlug ? expectedSlug === slug : null, detail: expectedSlug ? (expectedSlug === slug ? slug : `GITHUB_APP_SLUG is not the App's slug (${slug})`) : "GITHUB_APP_SLUG missing" });

  const permissions = (app.body.permissions ?? {}) as Record<string, string>;
  const writes = Object.entries(permissions).filter(([, level]) => level !== "read").map(([name, level]) => `${name}: ${level}`);
  rows.push({ check: "Read-only", ok: writes.length === 0, detail: writes.length ? `has write access, remove it: ${writes.join(", ")}` : "every permission is read" });

  const events = new Set((app.body.events ?? []) as string[]);
  const wanted = ["pull_request", "pull_request_review", "check_run", "check_suite", "status", "issue_comment"];
  const missing = wanted.filter((event) => !events.has(event));
  rows.push({ check: "Events", ok: missing.length === 0, detail: missing.length ? `missing: ${missing.join(", ")}` : wanted.join(", ") });

  const installation = await githubAsApp(jwt, `/repos/${REPO.owner}/${REPO.name}/installation`);
  const installationId = installation.status === 200 ? String(installation.body?.id ?? "") : null;
  rows.push({
    check: `Installed on ${REPO.owner}/${REPO.name}`,
    ok: installation.status === 200,
    detail: installationId ? `installation ${installationId}` : installation.status === 404 ? "not installed there" : `GitHub answered ${installation.status}`,
  });

  // Each project using the repository must store this App's installation, or Ziki can't read its pull requests.
  const repoUrl = `https://github.com/${REPO.owner}/${REPO.name}`;
  const [projects, repositories] = await Promise.all([
    prisma.project.findMany({ where: { repoUrl: { equals: repoUrl, mode: "insensitive" } }, select: { slug: true, githubInstallationId: true, organisation: { select: { slug: true } } } }),
    prisma.projectRepository.findMany({ where: { url: { equals: repoUrl, mode: "insensitive" }, githubInstallationId: { not: null } }, select: { githubInstallationId: true, project: { select: { slug: true, organisation: { select: { slug: true } } } } } }),
  ]);
  for (const project of projects) {
    const stored = project.githubInstallationId;
    rows.push({
      check: `Project ${project.organisation.slug}/${project.slug}`,
      ok: Boolean(installationId) && stored === installationId,
      detail: !stored ? "no installation stored: connect it in Project Settings" : stored === installationId ? `stores installation ${stored}` : `stores installation ${stored}, not this App's (${installationId ?? "none"}): reconnect it in Project Settings`,
    });
  }
  for (const repository of repositories) {
    rows.push({
      check: `Project ${repository.project.organisation.slug}/${repository.project.slug} (extra repository)`,
      ok: Boolean(installationId) && repository.githubInstallationId === installationId,
      detail: repository.githubInstallationId === installationId ? `stores installation ${repository.githubInstallationId}` : `stores installation ${repository.githubInstallationId}, not this App's: reconnect it in Project Settings`,
    });
  }
  return rows;
}

function escape(text: string): string {
  return text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

export async function GET() {
  const rows = await checks();
  const mark = (ok: boolean | null) => (ok === null ? "–" : ok ? "✅" : "❌");
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="robots" content="noindex"><meta name="viewport" content="width=device-width, initial-scale=1"><title>GitHub secrets check</title>
<style>body{font:15px/1.5 system-ui,sans-serif;margin:32px auto;max-width:760px;padding:0 16px;color:#111}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #e5e5e5;padding:8px;text-align:left;vertical-align:top}th{color:#666;font-weight:500}td:first-child{width:28px}</style></head>
<body><h1>GitHub secrets check</h1><p>Temporary. Shows whether each secret is right, never its value.</p>
<table><tr><th></th><th>Check</th><th>Result</th></tr>${rows.map((row) => `<tr><td>${mark(row.ok)}</td><td>${escape(row.check)}</td><td>${escape(row.detail)}</td></tr>`).join("")}</table>
<p style="color:#666">Checked ${new Date().toISOString()}</p></body></html>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}
