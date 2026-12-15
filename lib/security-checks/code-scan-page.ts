/**
 * A website scan's Code scan page (18 Nov call), where its code scan is connected and followed, under the same three
 * steps as the website's other pages. A code scan's own pages send you here, keeping `?fix` (a finding's "Fix it for
 * me").
 */
export function codeScanPage(siteCheckId: string, query: { fix?: string | string[] } = {}): string {
  const fix = Array.isArray(query.fix) ? query.fix.join(",") : query.fix;
  const rest = fix ? new URLSearchParams({ fix }).toString() : "";
  return `/security/checks/${encodeURIComponent(siteCheckId)}/code${rest ? `?${rest}` : ""}`;
}
