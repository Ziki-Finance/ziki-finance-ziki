import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mockOptionalUser = vi.fn();
const mockIsAdminOfOrganisation = vi.fn();
const mockProjectFindUnique = vi.fn();
const mockLinearConnectionFindUnique = vi.fn();
const mockLinearConnectionUpsert = vi.fn();
const mockLinearConnectionDelete = vi.fn();
const mockLinearMappingFindFirst = vi.fn();
const mockLinearMappingUpsert = vi.fn();
const mockLinearMappingDeleteMany = vi.fn();
const mockQueryRaw = vi.fn();
const mockFetchLinearTeamsAndProjects = vi.fn();
const mockFetchLinearWorkspaceInfo = vi.fn();

const txMock = {
  $queryRaw: (...args: unknown[]) => mockQueryRaw(...args),
  linearConnection: {
    findUnique: (...args: unknown[]) => mockLinearConnectionFindUnique(...args),
    upsert: (...args: unknown[]) => mockLinearConnectionUpsert(...args),
  },
  linearProjectMapping: {
    findFirst: (...args: unknown[]) => mockLinearMappingFindFirst(...args),
    upsert: (...args: unknown[]) => mockLinearMappingUpsert(...args),
    deleteMany: (...args: unknown[]) => mockLinearMappingDeleteMany(...args),
  },
};

vi.mock("@/lib/auth-helpers", () => ({
  optionalUser: () => mockOptionalUser(),
}));

vi.mock("@/lib/agents/membership", () => ({
  isAdminOfOrganisation: (...args: unknown[]) => mockIsAdminOfOrganisation(...args),
}));

vi.mock("@/lib/linear/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/linear/client")>();
  return {
    ...actual,
    fetchLinearTeamsAndProjects: (...args: unknown[]) => mockFetchLinearTeamsAndProjects(...args),
    fetchLinearWorkspaceInfo: (...args: unknown[]) => mockFetchLinearWorkspaceInfo(...args),
  };
});

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: async <T>(fn: (tx: typeof txMock) => Promise<T>) => fn(txMock),
    project: {
      findUnique: (...args: unknown[]) => mockProjectFindUnique(...args),
    },
    linearConnection: {
      findUnique: (...args: unknown[]) => mockLinearConnectionFindUnique(...args),
      upsert: (...args: unknown[]) => mockLinearConnectionUpsert(...args),
      delete: (...args: unknown[]) => mockLinearConnectionDelete(...args),
      update: vi.fn().mockResolvedValue(null),
    },
    linearProjectMapping: {
      findFirst: (...args: unknown[]) => mockLinearMappingFindFirst(...args),
      upsert: (...args: unknown[]) => mockLinearMappingUpsert(...args),
      deleteMany: (...args: unknown[]) => mockLinearMappingDeleteMany(...args),
    },
  },
}));

import { POST as connectApiKeyPost } from "@/app/api/linear/connect-api-key/route";
import { DELETE as connectionDelete } from "@/app/api/linear/connection/route";
import { GET as resourcesGet } from "@/app/api/linear/resources/route";
import { PUT as mappingPut, DELETE as mappingDelete } from "@/app/api/linear/project-mapping/route";

const TEST_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

const SAMPLE_TEAMS = [
  {
    id: "team_1",
    key: "ENG",
    name: "Engineering",
    projects: [{ id: "lp_1", name: "Web App", state: "started" }],
  },
];

describe("Linear Feature 1 API routes", () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalEncKey = process.env.LINEAR_TOKEN_ENCRYPTION_KEY;

  beforeEach(() => {
    vi.clearAllMocks();
    (process.env as Record<string, string | undefined>).NODE_ENV = "test";
    process.env.LINEAR_TOKEN_ENCRYPTION_KEY = TEST_KEY;
    mockFetchLinearTeamsAndProjects.mockResolvedValue(SAMPLE_TEAMS);
  });

  afterEach(() => {
    (process.env as Record<string, string | undefined>).NODE_ENV = originalNodeEnv;
    if (originalEncKey === undefined) delete process.env.LINEAR_TOKEN_ENCRYPTION_KEY;
    else process.env.LINEAR_TOKEN_ENCRYPTION_KEY = originalEncKey;
  });

  it("hard-gates POST /api/linear/connect-api-key to 404 in production", async () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    const req = new NextRequest("http://localhost:3001/api/linear/connect-api-key", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ organisationId: "org_1", apiKey: "lin_api_1234567890" }),
    });
    const res = await connectApiKeyPost(req);
    expect(res.status).toBe(404);
  });

  it("clears stale mappings when switching to a different Linear workspace and preserves them for the same workspace", async () => {
    mockOptionalUser.mockResolvedValue({ id: "owner_1", role: "user" });
    mockIsAdminOfOrganisation.mockResolvedValue(true);

    // Switching workspace: old linearOrgId !== new linearOrgId
    mockFetchLinearWorkspaceInfo.mockResolvedValue({ id: "lin_org_new", name: "New WS", urlKey: "new-ws" });
    mockLinearConnectionFindUnique.mockResolvedValueOnce(null); // check if lin_org_new is connected elsewhere
    mockQueryRaw.mockResolvedValueOnce([{ id: "conn_1", linearOrgId: "lin_org_old" }]); // locked existing row
    mockLinearConnectionUpsert.mockResolvedValue({
      id: "conn_1",
      linearOrgId: "lin_org_new",
      linearOrgName: "New WS",
      linearOrgUrlKey: "new-ws",
      authType: "api_key",
    });

    const switchReq = new NextRequest("http://localhost:3001/api/linear/connect-api-key", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ organisationId: "org_1", apiKey: "lin_api_new_workspace_key" }),
    });
    expect((await connectApiKeyPost(switchReq)).status).toBe(200);
    expect(mockLinearMappingDeleteMany).toHaveBeenCalledWith({ where: { connectionId: "conn_1" } });

    // Same workspace reconnect: should preserve mappings
    vi.clearAllMocks();
    mockOptionalUser.mockResolvedValue({ id: "owner_1", role: "user" });
    mockIsAdminOfOrganisation.mockResolvedValue(true);
    mockFetchLinearWorkspaceInfo.mockResolvedValue({ id: "lin_org_new", name: "New WS", urlKey: "new-ws" });
    mockLinearConnectionFindUnique.mockResolvedValueOnce({ organisationId: "org_1" });
    mockQueryRaw.mockResolvedValueOnce([{ id: "conn_1", linearOrgId: "lin_org_new" }]);
    mockLinearConnectionUpsert.mockResolvedValue({
      id: "conn_1",
      linearOrgId: "lin_org_new",
      linearOrgName: "New WS",
      linearOrgUrlKey: "new-ws",
      authType: "api_key",
    });

    const sameReq = new NextRequest("http://localhost:3001/api/linear/connect-api-key", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ organisationId: "org_1", apiKey: "lin_api_same_workspace_key" }),
    });
    expect((await connectApiKeyPost(sameReq)).status).toBe(200);
    expect(mockLinearMappingDeleteMany).not.toHaveBeenCalled();
  });

  it("rejects disabled connections on GET /api/linear/resources and PUT /api/linear/project-mapping", async () => {
    mockOptionalUser.mockResolvedValue({ id: "owner_1", role: "user" });
    mockIsAdminOfOrganisation.mockResolvedValue(true);
    mockLinearConnectionFindUnique.mockResolvedValue({ id: "conn_1", enabled: false });

    const resReq = new NextRequest("http://localhost:3001/api/linear/resources?organisationId=org_1");
    expect((await resourcesGet(resReq)).status).toBe(409);

    mockProjectFindUnique.mockResolvedValue({ id: "proj_1", name: "Web", organisationId: "org_1" });
    const mapReq = new NextRequest("http://localhost:3001/api/linear/project-mapping", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId: "proj_1", linearTeamId: "team_1" }),
    });
    expect((await mappingPut(mapReq)).status).toBe(409);
  });

  it("rejects unauthenticated and non-admin callers on PUT /api/linear/project-mapping", async () => {
    mockProjectFindUnique.mockResolvedValue({ id: "proj_1", name: "Web", organisationId: "org_1" });

    mockOptionalUser.mockResolvedValue(null);
    const req1 = new NextRequest("http://localhost:3001/api/linear/project-mapping", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId: "proj_1", linearTeamId: "team_1" }),
    });
    expect((await mappingPut(req1)).status).toBe(401);

    mockOptionalUser.mockResolvedValue({ id: "user_1", role: "user" });
    mockIsAdminOfOrganisation.mockResolvedValue(false);
    const req2 = new NextRequest("http://localhost:3001/api/linear/project-mapping", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId: "proj_1", linearTeamId: "team_1" }),
    });
    expect((await mappingPut(req2)).status).toBe(403);
  });

  it("rejects invalid Linear team or mismatched Linear project IDs with 400", async () => {
    mockProjectFindUnique.mockResolvedValue({ id: "proj_1", name: "Web", organisationId: "org_1" });
    mockOptionalUser.mockResolvedValue({ id: "owner_1", role: "user" });
    mockIsAdminOfOrganisation.mockResolvedValue(true);
    mockLinearConnectionFindUnique.mockResolvedValue({ id: "conn_1", enabled: true });

    const badTeamReq = new NextRequest("http://localhost:3001/api/linear/project-mapping", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId: "proj_1", linearTeamId: "team_missing" }),
    });
    expect((await mappingPut(badTeamReq)).status).toBe(400);

    const badProjReq = new NextRequest("http://localhost:3001/api/linear/project-mapping", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId: "proj_1", linearTeamId: "team_1", linearProjectId: "lp_wrong" }),
    });
    expect((await mappingPut(badProjReq)).status).toBe(400);
  });

  it("returns 409 Conflict on duplicate scope and on concurrent P2002 database collision", async () => {
    mockProjectFindUnique.mockResolvedValue({ id: "proj_1", name: "Web", organisationId: "org_1" });
    mockOptionalUser.mockResolvedValue({ id: "owner_1", role: "user" });
    mockIsAdminOfOrganisation.mockResolvedValue(true);
    mockLinearConnectionFindUnique.mockResolvedValue({ id: "conn_1", linearOrgId: "ws_1", enabled: true });

    // Pre-check conflict
    mockQueryRaw.mockResolvedValueOnce([{ id: "conn_1", linearOrgId: "ws_1", enabled: true }]);
    mockLinearMappingFindFirst
      .mockResolvedValueOnce({ id: "map_other" })
      .mockResolvedValueOnce({ project: { name: "Mobile" } });

    const req1 = new NextRequest("http://localhost:3001/api/linear/project-mapping", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId: "proj_1", linearTeamId: "team_1", linearProjectId: null }),
    });
    const res1 = await mappingPut(req1);
    expect(res1.status).toBe(409);
    expect(((await res1.json()) as { error: string }).error).toContain("Mobile");

    // Concurrent race: pre-check passes, DB throws P2002
    mockQueryRaw.mockResolvedValueOnce([{ id: "conn_1", linearOrgId: "ws_1", enabled: true }]);
    mockLinearMappingFindFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ project: { name: "Mobile" } });
    mockLinearMappingUpsert.mockRejectedValueOnce({ code: "P2002" });

    const req2 = new NextRequest("http://localhost:3001/api/linear/project-mapping", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId: "proj_1", linearTeamId: "team_1", linearProjectId: null }),
    });
    const res2 = await mappingPut(req2);
    expect(res2.status).toBe(409);
    expect(((await res2.json()) as { error: string }).error).toContain("Mobile");
  });

  it("rejects stale mapping save with 409 if the workspace changed while validating against Linear", async () => {
    mockProjectFindUnique.mockResolvedValue({ id: "proj_1", name: "Web", organisationId: "org_1" });
    mockOptionalUser.mockResolvedValue({ id: "owner_1", role: "user" });
    mockIsAdminOfOrganisation.mockResolvedValue(true);
    mockLinearConnectionFindUnique.mockResolvedValue({ id: "conn_1", linearOrgId: "ws_A", enabled: true });
    // By the time FOR UPDATE lock is acquired after Linear HTTP call, workspace switched to ws_B
    mockQueryRaw.mockResolvedValueOnce([{ id: "conn_1", linearOrgId: "ws_B", enabled: true }]);

    const req = new NextRequest("http://localhost:3001/api/linear/project-mapping", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId: "proj_1", linearTeamId: "team_1" }),
    });
    const res = await mappingPut(req);
    expect(res.status).toBe(409);
    expect(mockLinearMappingUpsert).not.toHaveBeenCalled();
  });

  it("persists canonical Linear names and scopeKey (ignoring spoofed client names) and deletes cleanly", async () => {
    mockProjectFindUnique.mockResolvedValue({ id: "proj_1", name: "Web", organisationId: "org_1" });
    mockOptionalUser.mockResolvedValue({ id: "owner_1", role: "user" });
    mockIsAdminOfOrganisation.mockResolvedValue(true);
    mockLinearConnectionFindUnique.mockResolvedValue({ id: "conn_1", linearOrgId: "ws_1", enabled: true });
    mockQueryRaw.mockResolvedValueOnce([{ id: "conn_1", linearOrgId: "ws_1", enabled: true }]);
    mockLinearMappingFindFirst.mockResolvedValue(null);
    mockLinearMappingUpsert.mockImplementation(async ({ create }: { create: Record<string, unknown> }) => create);

    const putReq = new NextRequest("http://localhost:3001/api/linear/project-mapping", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        projectId: "proj_1",
        linearTeamId: "team_1",
        linearTeamKey: "SPOOF",
        linearTeamName: "Spoofed Team",
        linearProjectId: "lp_1",
        linearProjectName: "Spoofed Project",
      }),
    });
    const putRes = await mappingPut(putReq);
    expect(putRes.status).toBe(200);
    const body = (await putRes.json()) as { mapping: Record<string, unknown> };
    expect(body.mapping.linearTeamKey).toBe("ENG");
    expect(body.mapping.linearTeamName).toBe("Engineering");
    expect(body.mapping.linearProjectName).toBe("Web App");
    expect(body.mapping.scopeKey).toBe("team:team_1:project:lp_1");

    mockLinearMappingDeleteMany.mockResolvedValue({ count: 1 });
    const delReq = new NextRequest("http://localhost:3001/api/linear/project-mapping?projectId=proj_1", {
      method: "DELETE",
    });
    const delRes = await mappingDelete(delReq);
    expect(delRes.status).toBe(200);
    expect(mockLinearMappingDeleteMany).toHaveBeenCalledWith({ where: { projectId: "proj_1" } });
  });

  it("allows org owner/admin to disconnect Linear via DELETE /api/linear/connection", async () => {
    mockOptionalUser.mockResolvedValue({ id: "admin_1", role: "user" });
    mockIsAdminOfOrganisation.mockResolvedValue(true);
    mockLinearConnectionFindUnique.mockResolvedValue({
      id: "conn_1",
      authType: "api_key",
      accessTokenEncrypted: "enc",
    });
    mockLinearConnectionDelete.mockResolvedValue({ id: "conn_1" });

    const req = new NextRequest("http://localhost:3001/api/linear/connection?organisationId=org_1", {
      method: "DELETE",
    });
    const res = await connectionDelete(req);
    expect(res.status).toBe(200);
    expect(mockLinearConnectionDelete).toHaveBeenCalledWith({ where: { id: "conn_1" } });
  });
});
