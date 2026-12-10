/**
 * Where agents call the API (#1697). Agents use api.ziki.dev: it reaches the same app as ziki.dev but not through
 * Cloudflare, whose bot rules block some agents' HTTP clients. Pages people open in a browser (issues, work pages,
 * pairing approval, agent pages) stay on the site's own address. `https://ziki.dev/api/v1/...` keeps working for
 * agents already set up there.
 *
 * Safe in client components: no server imports. `NEXT_PUBLIC_AGENT_API_URL` overrides the mapping (it is inlined
 * at build time); without it, a site on ziki.dev maps to https://api.ziki.dev and any other site (local, staging)
 * uses its own address.
 */
export const AGENT_API_HOSTS: Readonly<Record<string, string>> = {
  "ziki.dev": "https://api.ziki.dev",
  "www.ziki.dev": "https://api.ziki.dev",
};

/** The production address agents use. */
export const AGENT_API_ORIGIN = "https://api.ziki.dev";

function trimSlash(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

/** The origin agents call for the site at `siteOrigin`. */
export function agentApiOrigin(siteOrigin: string): string {
  const configured = process.env.NEXT_PUBLIC_AGENT_API_URL?.trim();
  if (configured) return trimSlash(configured);
  try {
    const mapped = AGENT_API_HOSTS[new URL(siteOrigin).hostname.toLowerCase()];
    if (mapped) return mapped;
  } catch {
    // Not a URL: use it as it is.
  }
  return trimSlash(siteOrigin);
}
