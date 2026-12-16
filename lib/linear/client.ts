import { LinearClient } from "@linear/sdk";
import type { LinearConnection } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { decryptLinearToken, encryptLinearToken } from "@/lib/linear/crypto";
import { refreshLinearOAuthToken } from "@/lib/linear/oauth";

const TOKEN_REFRESH_BUFFER_MS = 5 * 60 * 1000;
const PAGE_SIZE = 100;
const MAX_PAGES = 25;

export type LinearWorkspaceInfo = {
  id: string;
  name: string;
  urlKey: string | null;
};

export type LinearProjectOption = {
  id: string;
  name: string;
  state: string;
};

export type LinearTeamOption = {
  id: string;
  key: string;
  name: string;
  projects: LinearProjectOption[];
};

type PageInfo = {
  hasNextPage: boolean;
  endCursor?: string | null;
};

const ORGANIZATION_QUERY = /* GraphQL */ `
  query ZikiLinearOrganization {
    organization {
      id
      name
      urlKey
    }
  }
`;

const TEAMS_PAGE_QUERY = /* GraphQL */ `
  query ZikiLinearTeamsPage($first: Int!, $after: String) {
    teams(first: $first, after: $after) {
      nodes {
        id
        key
        name
        projects(first: $first) {
          nodes {
            id
            name
            state
          }
          pageInfo {
            hasNextPage
            endCursor
          }
        }
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
  }
`;

const TEAM_PROJECTS_PAGE_QUERY = /* GraphQL */ `
  query ZikiLinearTeamProjectsPage($teamId: String!, $first: Int!, $after: String) {
    team(id: $teamId) {
      projects(first: $first, after: $after) {
        nodes {
          id
          name
          state
        }
        pageInfo {
          hasNextPage
          endCursor
        }
      }
    }
  }
`;

/**
 * Builds the normalized unique scope key for a `(linearTeamId, linearProjectId)` pair.
 */
export function buildLinearScopeKey(linearTeamId: string, linearProjectId?: string | null): string {
  return linearProjectId ? `team:${linearTeamId}:project:${linearProjectId}` : `team:${linearTeamId}`;
}

function createSdkClient(auth: { authType: "oauth" | "api_key"; token: string }): LinearClient {
  if (auth.authType === "api_key") {
    return new LinearClient({ apiKey: auth.token });
  }
  return new LinearClient({ accessToken: auth.token });
}

/**
 * Fetches basic workspace metadata to validate an OAuth token or local API key.
 */
export async function fetchLinearWorkspaceInfo(auth: {
  authType: "oauth" | "api_key";
  token: string;
}): Promise<LinearWorkspaceInfo> {
  const client = createSdkClient(auth);
  const res = await client.client.rawRequest<
    { organization: { id: string; name: string; urlKey?: string | null } },
    Record<string, never>
  >(ORGANIZATION_QUERY);

  const org = res.data?.organization;
  if (!org?.id || !org?.name) {
    throw new Error("Could not read Linear workspace details from Linear API.");
  }
  return {
    id: org.id,
    name: org.name,
    urlKey: org.urlKey ?? null,
  };
}

export class LinearConnectionChangedError extends Error {
  constructor(message = "Linear connection changed while refreshing credentials.") {
    super(message);
    this.name = "LinearConnectionChangedError";
  }
}

export type LinearClientConnectionInput = Pick<
  LinearConnection,
  "id" | "linearOrgId" | "authType" | "accessTokenEncrypted" | "refreshTokenEncrypted" | "tokenExpiresAt"
>;

/**
 * Returns an authenticated LinearClient for a stored `LinearConnection`,
 * automatically refreshing short-lived OAuth tokens when near expiry.
 * Uses an optimistic compare-and-swap update so a stale refresh can never
 * overwrite credentials after a concurrent workspace switch or reconnect.
 */
export async function getLinearClientForConnection(
  connection: LinearClientConnectionInput,
): Promise<LinearClient> {
  let token = decryptLinearToken(connection.accessTokenEncrypted);
  let activeAuthType = connection.authType;

  const needsRefresh =
    connection.authType === "oauth" &&
    connection.refreshTokenEncrypted &&
    connection.tokenExpiresAt &&
    connection.tokenExpiresAt.getTime() - Date.now() <= TOKEN_REFRESH_BUFFER_MS;

  if (needsRefresh && connection.refreshTokenEncrypted) {
    const refreshToken = decryptLinearToken(connection.refreshTokenEncrypted);
    const refreshed = await refreshLinearOAuthToken(refreshToken);

    const nextExpiresAt =
      typeof refreshed.expires_in === "number"
        ? new Date(Date.now() + refreshed.expires_in * 1000)
        : null;

    const casResult = await prisma.linearConnection.updateMany({
      where: {
        id: connection.id,
        linearOrgId: connection.linearOrgId,
        authType: connection.authType,
        accessTokenEncrypted: connection.accessTokenEncrypted,
        refreshTokenEncrypted: connection.refreshTokenEncrypted,
      },
      data: {
        accessTokenEncrypted: encryptLinearToken(refreshed.access_token),
        ...(refreshed.refresh_token
          ? { refreshTokenEncrypted: encryptLinearToken(refreshed.refresh_token) }
          : {}),
        tokenExpiresAt: nextExpiresAt,
        lastError: null,
        lastErrorAt: null,
      },
    });

    if (casResult.count === 1) {
      token = refreshed.access_token;
    } else {
      // Connection changed concurrently (workspace switched, disabled, or another request rotated tokens).
      // Discard the stale refresh result and reload the latest row.
      const latest = await prisma.linearConnection.findUnique({
        where: { id: connection.id },
        select: {
          linearOrgId: true,
          authType: true,
          accessTokenEncrypted: true,
          enabled: true,
        },
      });
      if (!latest || !latest.enabled || latest.linearOrgId !== connection.linearOrgId) {
        throw new LinearConnectionChangedError();
      }
      activeAuthType = latest.authType;
      token = decryptLinearToken(latest.accessTokenEncrypted);
    }
  }

  return createSdkClient({ authType: activeAuthType, token });
}

type TeamProjectsPageData = {
  team?: {
    projects?: {
      nodes: LinearProjectOption[];
      pageInfo: PageInfo;
    };
  } | null;
};

type TeamsPageData = {
  teams: {
    nodes: Array<{
      id: string;
      key: string;
      name: string;
      projects: {
        nodes: LinearProjectOption[];
        pageInfo: PageInfo;
      };
    }>;
    pageInfo: PageInfo;
  };
};

async function fetchRemainingTeamProjects(
  client: LinearClient,
  teamId: string,
  initialCursor: string,
): Promise<LinearProjectOption[]> {
  const extra: LinearProjectOption[] = [];
  let cursor: string | null = initialCursor;

  for (let page = 0; page < MAX_PAGES && cursor; page++) {
    const res: { data?: TeamProjectsPageData } = await client.client.rawRequest<
      TeamProjectsPageData,
      { teamId: string; first: number; after: string }
    >(TEAM_PROJECTS_PAGE_QUERY, { teamId, first: PAGE_SIZE, after: cursor });

    const projConn = res.data?.team?.projects;
    if (!projConn) break;
    extra.push(...(projConn.nodes ?? []));
    cursor = projConn.pageInfo?.hasNextPage ? (projConn.pageInfo.endCursor ?? null) : null;
  }

  return extra;
}

/**
 * Lists all teams and their non-canceled projects in the connected Linear workspace,
 * following GraphQL cursor pagination for both teams and per-team projects.
 */
export async function fetchLinearTeamsAndProjects(
  connection: LinearClientConnectionInput,
): Promise<LinearTeamOption[]> {
  const client = await getLinearClientForConnection(connection);
  const teams: LinearTeamOption[] = [];
  let teamCursor: string | null = null;

  for (let page = 0; page < MAX_PAGES; page++) {
    const res: { data?: TeamsPageData } = await client.client.rawRequest<
      TeamsPageData,
      { first: number; after?: string }
    >(TEAMS_PAGE_QUERY, teamCursor ? { first: PAGE_SIZE, after: teamCursor } : { first: PAGE_SIZE });

    const teamConn = res.data?.teams;
    const nodes = teamConn?.nodes ?? [];

    for (const team of nodes) {
      const allProjects: LinearProjectOption[] = [...(team.projects?.nodes ?? [])];
      if (team.projects?.pageInfo?.hasNextPage && team.projects.pageInfo.endCursor) {
        const moreProjects = await fetchRemainingTeamProjects(
          client,
          team.id,
          team.projects.pageInfo.endCursor,
        );
        allProjects.push(...moreProjects);
      }

      teams.push({
        id: team.id,
        key: team.key,
        name: team.name,
        projects: allProjects
          .filter((project) => project.state !== "canceled")
          .sort((a, b) => a.name.localeCompare(b.name)),
      });
    }

    if (!teamConn?.pageInfo?.hasNextPage || !teamConn.pageInfo.endCursor) {
      break;
    }
    teamCursor = teamConn.pageInfo.endCursor;
  }

  return teams.sort((a, b) => a.name.localeCompare(b.name));
}
