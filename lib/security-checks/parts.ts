import type { SecuritySeverity, SecurityTargetKind } from "@prisma/client";
import { SEVERITY_LABEL } from "@/lib/security-severity";

/**
 * A security check's parts and its report summary (#security-checks). Fixed, never AI (#ai): every scan of a kind
 * of target checks the same core checklist, and the summary is the plain count of what was found.
 */

/** At most this many parts in one check: the core checklist and any an agent adds. */
export const MAX_PARTS = 20;

export type PlannedPart = { title: string; instructions: string };
export type SummaryInput = { severity: SecuritySeverity; title: string };

/**
 * The core checklist (18 Nov, Tolu): the parts every scan of this kind of target checks, first scan or rescan, so
 * two scans of the same site cover the same ground. Titles are stable: a rescan matches parts by them. Plain, safe,
 * look-only.
 */
export function coreParts(kind: SecurityTargetKind, value: string): PlannedPart[] {
  if (kind === "repo") {
    return [
      { title: "Secrets committed to the repo", instructions: `Look through ${value} for API keys, passwords, tokens or private keys committed in code, config or history-visible files.` },
      { title: "Outdated dependencies with known problems", instructions: "Check the dependency files (package.json, requirements.txt, go.mod and similar) for versions with published security advisories." },
      { title: "Authentication and sessions in the code", instructions: "Read how sign-in, sessions and password storage are handled; note weak hashing, missing expiry or unsafe cookies." },
      { title: "Access checks on server routes", instructions: "Look for routes or handlers that read or change data without checking who is asking." },
      { title: "Injection risks", instructions: "Look for SQL, shell or template strings built from user input without escaping or parameters." },
      { title: "Configuration and environment files", instructions: "Check example and committed config for unsafe defaults: debug on, open CORS, default credentials." },
      { title: "CI and deployment files", instructions: "Read workflow and deploy files for secrets printed to logs, unpinned actions or overly broad permissions." },
      { title: "Security policy and reporting", instructions: "Check whether the repo says how to report a vulnerability (SECURITY.md) and pins its dependencies." },
    ];
  }
  if (kind === "server") {
    return [
      { title: "Open services", instructions: `Note which common public services ${value} answers on (web, mail, SSH) from what a normal connection shows. No port sweeps.` },
      { title: "TLS certificate and protocols", instructions: "Check the certificate is valid, not expiring soon, which names it lists, and that old protocols (TLS 1.0 and 1.1) and weak ciphers are refused." },
      { title: "Web server headers", instructions: "Read the response headers for missing security headers and version strings that reveal software." },
      { title: "Default pages and banners", instructions: "Look for default install pages or service banners that reveal software and versions." },
      { title: "Exposed admin or status pages", instructions: "Check whether well-known admin or status pages are reachable without signing in. Don't try to sign in." },
      { title: "DNS and mail settings", instructions: "For any domain pointing here, check SPF, DMARC and that DNS doesn't reveal internal names." },
    ];
  }
  return [
    { title: "Security headers", instructions: `Check ${value}'s response headers: Content-Security-Policy, Strict-Transport-Security, X-Frame-Options, Referrer-Policy, Permissions-Policy, the cross-origin headers and similar.` },
    { title: "TLS certificate and HTTPS", instructions: "Check the certificate is valid, not expiring soon and which names it lists; that HTTP redirects to HTTPS; and that old protocols (TLS 1.0 and 1.1) and weak ciphers are refused." },
    { title: "Cookies", instructions: "Check cookies set on the home page and other public pages for the Secure, HttpOnly and SameSite flags, and whether they are shared with every subdomain." },
    { title: "Exposed files", instructions: "Check whether common sensitive files are publicly readable, such as /.env, /.git/config or backup files. Only look; don't download more than needed to confirm." },
    { title: "Public files: robots.txt, security.txt and sitemap", instructions: "Read robots.txt, /.well-known/security.txt and the sitemap. Note internal or private paths they reveal, and a security.txt that is missing or expired." },
    { title: "Admin and status pages", instructions: "Check whether admin or status pages are reachable without signing in. Don't try to sign in." },
    { title: "Login, sign-up and account recovery pages", instructions: "Look at the sign-in, sign-up and password recovery pages for what they reveal (whether an account exists, detailed errors) and visible protections. Don't sign in or submit anything." },
    { title: "Forms and user input", instructions: "Look at public forms for missing protections visible from the page (no CSRF token, input reflected back unescaped). Don't submit anything." },
    { title: "Third-party scripts and libraries", instructions: "List scripts loaded from other sites, whether they use Subresource Integrity, and front-end libraries with known-vulnerable versions." },
    { title: "JavaScript files", instructions: "Read the site's public JavaScript for keys, tokens, internal addresses, source maps or debug output." },
    { title: "Error pages and information leaks", instructions: "Open one made-up address and note what error pages and response headers reveal: versions, stack traces, internal names or addresses." },
    { title: "DNS and email settings", instructions: "Check SPF, DMARC and DKIM for the domain, and that DNS doesn't expose internal names." },
  ];
}

/** Keeps only usable parts, trimmed, within the limits. */
export function cleanParts(parts: ReadonlyArray<{ title: string; instructions: string }>): PlannedPart[] {
  const seen = new Set<string>();
  const out: PlannedPart[] = [];
  for (const part of parts) {
    const title = part.title.trim().slice(0, 200);
    const instructions = part.instructions.trim().slice(0, 4000);
    if (title.length < 3 || !instructions || seen.has(title.toLowerCase())) continue;
    seen.add(title.toLowerCase());
    out.push({ title, instructions });
    if (out.length === MAX_PARTS) break;
  }
  return out;
}

// ---------------------------------------------------------------------------
// The report summary

const SEVERITIES_WORST_FIRST: SecuritySeverity[] = ["critical", "high", "medium", "low"];

/** The summary posted with the report: counts by severity and what to do first, nothing more. */
export function reportSummary(target: { value: string }, results: ReadonlyArray<SummaryInput>): string {
  if (results.length === 0) {
    return `We checked ${target.value} and didn't find any problems in the parts we looked at. Keep your software up to date, and check again after big changes.`;
  }
  const counts = SEVERITIES_WORST_FIRST.map((s) => [s, results.filter((r) => r.severity === s).length] as const).filter(([, n]) => n > 0);
  const list = counts.map(([s, n]) => `${n} ${SEVERITY_LABEL[s].toLowerCase()}`).join(", ");
  const worst = counts[0]![0];
  const advice =
    worst === "critical" || worst === "high"
      ? "Some of these could let someone reach your data or your users' accounts, so start with the most serious ones."
      : "None of these is urgent, but fixing them makes your site harder to attack.";
  return `We checked ${target.value} and found ${results.length} problem${results.length === 1 ? "" : "s"}: ${list}. ${advice} Open a finding to see exactly what's wrong and how to fix it.`;
}
