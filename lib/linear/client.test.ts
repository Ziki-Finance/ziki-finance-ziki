import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockRawRequest = vi.fn();
const mockUpdateMany = vi.fn();
const mockFindUnique = vi.fn();
const mockRefreshOAuthToken = vi.fn();
const mockSdkConstructor = vi.fn();

vi.mock("@linear/sdk", () => ({
  LinearClient: class MockLinearClient {
    client = { rawRequest: mockRawRequest };
    constructor(opts: unknown) {
      mockSdkConstructor(opts);
    }
  },
}));

vi.mock("@/lib/linear/oauth", () => ({
  refreshLinearOAuthToken: (...args: unknown[]) => mockRefreshOAuthToken(...args),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    linearConnection: {
      updateMany: (...args: unknown[]) => mockUpdateMany(...args),
      findUnique: (...args: unknown[]) => mockFindUnique(...args),
    },
  },
}));

import { encryptLinearToken } from "@/lib/linear/crypto";
import {
  buildLinearScopeKey,
  fetchLinearTeamsAndProjects,
  getLinearClientForConnection,
  LinearConnectionChangedError,
} from "@/lib/linear/client";

const TEST_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

describe("lib/linear/client", () => {
  const originalKey = process.env.LINEAR_TOKEN_ENCRYPTION_KEY;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.LINEAR_TOKEN_ENCRYPTION_KEY = TEST_KEY;
  });

  afterEach(() => {
    if (originalKey === undefined) delete process.env.LINEAR_TOKEN_ENCRYPTION_KEY;
    else process.env.LINEAR_TOKEN_ENCRYPTION_KEY = originalKey;
  });

  it("builds deterministic scopeKey values for team-wide and project-scoped mappings", () => {
    expect(buildLinearScopeKey("team_1", null)).toBe("team:team_1");
    expect(buildLinearScopeKey("team_1", undefined)).toBe("team:team_1");
    expect(buildLinearScopeKey("team_1", "proj_9")).toBe("team:team_1:project:proj_9");
  });

  it("paginates across multiple team pages and per-team project pages while filtering canceled projects", async () => {
    mockRawRequest
      .mockResolvedValueOnce({
        data: {
          teams: {
            nodes: [
              {
                id: "team_a",
                key: "ENG",
                name: "Engineering",
                projects: {
                  nodes: [
                    { id: "p1", name: "Beta", state: "started" },
                    { id: "p_canceled", name: "Dropped", state: "canceled" },
                  ],
                  pageInfo: { hasNextPage: true, endCursor: "proj_cursor_1" },
                },
              },
            ],
            pageInfo: { hasNextPage: true, endCursor: "team_cursor_1" },
          },
        },
      })
      .mockResolvedValueOnce({
        data: {
          team: {
            projects: {
              nodes: [{ id: "p2", name: "Alpha", state: "planned" }],
              pageInfo: { hasNextPage: false, endCursor: null },
            },
          },
        },
      })
      .mockResolvedValueOnce({
        data: {
          teams: {
            nodes: [
              {
                id: "team_b",
                key: "DES",
                name: "Design",
                projects: {
                  nodes: [],
                  pageInfo: { hasNextPage: false, endCursor: null },
                },
              },
            ],
            pageInfo: { hasNextPage: false, endCursor: null },
          },
        },
      });

    const teams = await fetchLinearTeamsAndProjects({
      id: "conn_1",
      linearOrgId: "ws_1",
      authType: "api_key",
      accessTokenEncrypted: encryptLinearToken("lin_api_test_key_123456"),
      refreshTokenEncrypted: null,
      tokenExpiresAt: null,
    });

    expect(mockRawRequest).toHaveBeenCalledTimes(3);
    expect(teams).toEqual([
      { id: "team_b", key: "DES", name: "Design", projects: [] },
      {
        id: "team_a",
        key: "ENG",
        name: "Engineering",
        projects: [
          { id: "p2", name: "Alpha", state: "planned" },
          { id: "p1", name: "Beta", state: "started" },
        ],
      },
    ]);
  });

  it("discards stale OAuth refresh when a concurrent workspace switch occurred (retaining workspace B credentials)", async () => {
    const oldAccessEnc = encryptLinearToken("wsA_old_access");
    const oldRefreshEnc = encryptLinearToken("wsA_old_refresh");
    const wsBAccessEnc = encryptLinearToken("wsB_access");

    mockRefreshOAuthToken.mockResolvedValueOnce({
      access_token: "wsA_refreshed_access",
      refresh_token: "wsA_refreshed_refresh",
      expires_in: 3600,
    });
    // CAS update matches 0 rows because workspace switched from ws_A to ws_B while refreshing
    mockUpdateMany.mockResolvedValueOnce({ count: 0 });
    mockFindUnique.mockResolvedValueOnce({
      linearOrgId: "ws_B",
      authType: "oauth",
      accessTokenEncrypted: wsBAccessEnc,
      enabled: true,
    });

    await expect(
      getLinearClientForConnection({
        id: "conn_1",
        linearOrgId: "ws_A",
        authType: "oauth",
        accessTokenEncrypted: oldAccessEnc,
        refreshTokenEncrypted: oldRefreshEnc,
        tokenExpiresAt: new Date(Date.now() - 1000),
      }),
    ).rejects.toBeInstanceOf(LinearConnectionChangedError);

    expect(mockUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: "conn_1",
          linearOrgId: "ws_A",
          authType: "oauth",
          accessTokenEncrypted: oldAccessEnc,
          refreshTokenEncrypted: oldRefreshEnc,
        },
      }),
    );
    expect(mockSdkConstructor).not.toHaveBeenCalled();
  });

  it("reloads and uses rotated credentials when another concurrent request refreshed the same workspace", async () => {
    const oldAccessEnc = encryptLinearToken("wsA_old_access");
    const oldRefreshEnc = encryptLinearToken("wsA_old_refresh");
    const winnerAccessEnc = encryptLinearToken("wsA_winner_access");

    mockRefreshOAuthToken.mockResolvedValueOnce({
      access_token: "wsA_loser_access",
      expires_in: 3600,
    });
    mockUpdateMany.mockResolvedValueOnce({ count: 0 });
    mockFindUnique.mockResolvedValueOnce({
      linearOrgId: "ws_A",
      authType: "oauth",
      accessTokenEncrypted: winnerAccessEnc,
      enabled: true,
    });

    await getLinearClientForConnection({
      id: "conn_1",
      linearOrgId: "ws_A",
      authType: "oauth",
      accessTokenEncrypted: oldAccessEnc,
      refreshTokenEncrypted: oldRefreshEnc,
      tokenExpiresAt: new Date(Date.now() - 1000),
    });

    expect(mockSdkConstructor).toHaveBeenCalledWith({ accessToken: "wsA_winner_access" });
  });
});
