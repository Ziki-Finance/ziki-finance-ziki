import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next-auth", () => ({ default: () => ({ auth: (handler: unknown) => handler }) }));
vi.mock("@/auth.config", () => ({ default: {} }));

const ORG = { id: "org-a", name: "Acme" };
const rows = [
  { document: "ziki", tag: "basics", title: "Basics", summary: "", body: "Shared basics.", position: 10, organisationId: null },
  { document: "ziki", tag: "core-rules", title: "Core Rules", summary: "", body: "Shared rules.", position: 20, organisationId: null },
  { document: "ziki", tag: "core-rules", title: "Acme Core Rules", summary: "", body: "Acme rules replace the shared ones.", position: 20, organisationId: "org-a" },
  { document: "ziki", tag: "deploys", title: "Acme deploys", summary: "", body: "Acme deploys on Fridays.", position: 5, organisationId: "org-a" },
  { document: "ziki", tag: "secret", title: "Other org", summary: "", body: "Another organisation's note.", position: 30, organisationId: "org-b" },
  { document: "ziki-api", tag: "onboarding", title: "Onboarding", summary: "", body: "### POST /api/v1/agents/me/key", position: 10, organisationId: null },
];
const session = vi.hoisted(() => ({ user: null as null | { id: string; role: string }, agentOrg: null as string | null }));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    organisation: { findFirst: vi.fn(async ({ where }: { where: { slug: string } }) => (where.slug === "acme" ? ORG : null)) },
    membership: { findFirst: vi.fn(async ({ where }: { where: { userId: string } }) => (where.userId === "member" ? { id: "m1" } : null)) },
    instruction: {
      findMany: vi.fn(async ({ where }: { where: { document: string; OR?: { organisationId: string | null }[]; organisationId?: null } }) => {
        const orgIds = where.OR ? where.OR.map((clause) => clause.organisationId) : [null];
        return rows.filter((row) => row.document === where.document && orgIds.includes(row.organisationId)).sort((a, b) => a.position - b.position);
      }),
    },
  },
}));
vi.mock("@/lib/agents/require-agent", () => ({
  requireAgent: vi.fn(async () => {
    if (!session.agentOrg) throw new Error("bad key");
    return { organisationId: session.agentOrg };
  }),
}));
vi.mock("@/lib/auth-helpers", () => ({ optionalUser: vi.fn(async () => session.user) }));

import { GET as getLlms } from "@/app/llms.txt/route";
import { GET as getGuide } from "@/app/[org]/ziki.md/route";
import { GET as getApi } from "@/app/[org]/ziki-api.md/route";
import { isPublicPath } from "@/middleware";

const guide = (org: string, headers?: Record<string, string>) =>
  getGuide(new Request(`https://ziki.dev/${org}/ziki.md`, { headers }), { params: Promise.resolve({ org }) });
const api = (org: string, headers?: Record<string, string>) =>
  getApi(new Request(`https://ziki.dev/${org}/ziki-api.md`, { headers }), { params: Promise.resolve({ org }) });

describe("agent documents (#instructions, #ziki-docs)", () => {
  beforeEach(() => {
    session.user = null;
    session.agentOrg = null;
  });

  it("serves /llms.txt as a short public start page that sends connected agents to their organisation's ziki.md and ziki-api.md", async () => {
    expect(isPublicPath("/llms.txt")).toBe(true);
    const body = await (await getLlms(new Request("https://ziki.dev/llms.txt"))).text();
    expect(body).toContain("/<your-org>/ziki.md");
    expect(body).toContain("/<your-org>/ziki-api.md");
    expect(Buffer.byteLength(body, "utf8")).toBeLessThan(4_000);
  });

  it("serves an organisation's ziki.md as one file: the template's sections, its own replacing the same tag, the rest added", async () => {
    session.agentOrg = "org-a";
    const res = await guide("acme", { authorization: "Bearer key" });
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain('<instruction tag="basics">\n## Basics');
    expect(body).toContain("Acme rules replace the shared ones.");
    expect(body).not.toContain("Shared rules.");
    expect(body).toContain('<instruction tag="deploys">');
    expect(body.indexOf('tag="core-rules"')).toBeLessThan(body.indexOf('tag="deploys"'));
    expect(body).not.toContain("Another organisation's note.");
    // The API reference is its own document, not part of the guide.
    expect(body).not.toContain("POST /api/v1/agents/me/key");
    const cached = await guide("acme", { authorization: "Bearer key", "if-none-match": res.headers.get("etag")! });
    expect(cached.status).toBe(304);
  });

  it("serves ziki-api.md with only the API sections", async () => {
    session.agentOrg = "org-a";
    const body = await (await api("acme", { authorization: "Bearer key" })).text();
    expect(body).toContain("POST /api/v1/agents/me/key");
    expect(body).not.toContain("Shared basics.");
  });

  it("refuses another organisation's key, a bad key, a signed-out reader and a non-member", async () => {
    session.agentOrg = "org-b";
    expect((await guide("acme", { authorization: "Bearer key" })).status).toBe(404);
    expect((await api("acme", { authorization: "Bearer key" })).status).toBe(404);
    session.agentOrg = null;
    expect((await guide("acme", { authorization: "Bearer bad" })).status).toBe(404);
    expect((await guide("acme")).status).toBe(404);
    session.user = { id: "stranger", role: "user" };
    expect((await guide("acme")).status).toBe(404);
    session.user = { id: "member", role: "user" };
    expect((await guide("acme")).status).toBe(200);
    expect((await guide("nowhere")).status).toBe(404);
  });
});

describe("where agents call the API (#1697)", () => {
  it("sends agents on ziki.dev to api.ziki.dev, outside Cloudflare, and keeps any other site as it is", async () => {
    const { agentApiOrigin } = await import("@/lib/agent-api-origin");
    expect(agentApiOrigin("https://ziki.dev")).toBe("https://api.ziki.dev");
    expect(agentApiOrigin("https://www.ziki.dev/")).toBe("https://api.ziki.dev");
    expect(agentApiOrigin("http://localhost:3001/")).toBe("http://localhost:3001");
  });

  it("gives a newly connected agent only api.ziki.dev for its calls", async () => {
    const { agentBootstrapMessage } = await import("@/lib/agents/bootstrap-message");
    const text = agentBootstrapMessage({ origin: "https://ziki.dev", apiKey: "zk_test", organisationName: "Acme" });
    expect(text).toContain("GET https://api.ziki.dev/api/v1/agents/me");
    expect(text).not.toMatch(/https:\/\/ziki\.dev/);
  });
});
