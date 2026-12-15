/**
 * Old business links from emails: ziki.dev/r/<code>. A link someone already emailed simply opens Ziki's home page. The redirect is a path, not an
 * absolute URL: behind the proxy the request's own address is the server's internal one.
 */
export function GET() {
  return new Response(null, { status: 307, headers: { Location: "/", "Cache-Control": "no-store" } });
}
