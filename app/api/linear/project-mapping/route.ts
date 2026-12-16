import { Prisma } from "@prisma/client";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireLinearOrgAdmin } from "@/lib/linear/auth";
import {
  buildLinearScopeKey,
  fetchLinearTeamsAndProjects,
  LinearConnectionChangedError,
} from "@/lib/linear/client";

export const runtime = "nodejs";

const upsertMappingSchema = z
  .object({
    projectId: z.string().trim().min(1),
    linearTeamId: z.string().trim().min(1).max(128),
    linearTeamKey: z.string().trim().min(1).max(32).optional(),
    linearTeamName: z.string().trim().min(1).max(128).optional(),
    linearProjectId: z.string().trim().min(1).max(128).nullable().optional(),
    linearProjectName: z.string().trim().min(1).max(128).nullable().optional(),
    syncEnabled: z.boolean().optional(),
    syncComments: z.boolean().optional(),
  })
  .strict();

function isUniqueConstraintError(err: unknown): boolean {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
    return true;
  }
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === "P2002"
  );
}

/**
 * PUT /api/linear/project-mapping
 * Validates the target team (and optional project) against the connected Linear workspace,
 * then creates or updates the Ziki Project <-> Linear mapping with DB-enforced scope uniqueness.
 */
export async function PUT(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = upsertMappingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid Linear project mapping payload." }, { status: 400 });
  }

  const data = parsed.data;
  const project = await prisma.project.findUnique({
    where: { id: data.projectId },
    select: { id: true, name: true, organisationId: true },
  });
  if (!project) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }

  const authResult = await requireLinearOrgAdmin(project.organisationId);
  if (!authResult.ok) return authResult.response;

  const connection = await prisma.linearConnection.findUnique({
    where: { organisationId: project.organisationId },
    select: {
      id: true,
      linearOrgId: true,
      enabled: true,
      authType: true,
      accessTokenEncrypted: true,
      refreshTokenEncrypted: true,
      tokenExpiresAt: true,
    },
  });
  if (!connection) {
    return NextResponse.json(
      { error: "Connect Linear for this organisation before mapping a project." },
      { status: 400 },
    );
  }
  if (!connection.enabled) {
    return NextResponse.json(
      { error: "Linear connection is disabled for this organisation." },
      { status: 409 },
    );
  }

  // Validate submitted team/project against the live connected Linear workspace
  // and persist Linear's canonical identifiers, key, and names.
  let teams;
  try {
    teams = await fetchLinearTeamsAndProjects(connection);
  } catch (err) {
    if (err instanceof LinearConnectionChangedError) {
      return NextResponse.json(
        { error: "The organisation's Linear connection changed while saving. Reload teams and try again." },
        { status: 409 },
      );
    }
    return NextResponse.json(
      { error: "Could not verify Linear team and project. Reconnect Linear if the token was revoked." },
      { status: 502 },
    );
  }

  const resolvedTeam = teams.find((team) => team.id === data.linearTeamId);
  if (!resolvedTeam) {
    return NextResponse.json(
      { error: "Selected Linear team was not found in the connected workspace." },
      { status: 400 },
    );
  }

  const requestedLinearProjectId = data.linearProjectId ?? null;
  let resolvedLinearProject: { id: string; name: string } | null = null;
  if (requestedLinearProjectId) {
    const match = resolvedTeam.projects.find((p) => p.id === requestedLinearProjectId);
    if (!match) {
      return NextResponse.json(
        { error: "Selected Linear project does not belong to the chosen Linear team." },
        { status: 400 },
      );
    }
    resolvedLinearProject = { id: match.id, name: match.name };
  }

  const scopeKey = buildLinearScopeKey(resolvedTeam.id, resolvedLinearProject?.id ?? null);
  const expectedLinearOrgId = connection.linearOrgId;

  async function buildConflictResponse() {
    const conflict = await prisma.linearProjectMapping.findFirst({
      where: {
        connectionId: connection!.id,
        scopeKey,
        projectId: { not: project!.id },
      },
      select: { project: { select: { name: true } } },
    });
    const label = resolvedLinearProject ? "project" : "team";
    const ownerName = conflict?.project?.name;
    return NextResponse.json(
      {
        error: ownerName
          ? `This Linear ${label} is already mapped to Ziki project "${ownerName}".`
          : `This Linear ${label} is already mapped to another Ziki project.`,
      },
      { status: 409 },
    );
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      // Lock the connection row so a concurrent workspace switch or disable cannot race with this save.
      const lockedRows = await tx.$queryRaw<
        Array<{ id: string; linearOrgId: string; enabled: boolean }>
      >`SELECT "id", "linearOrgId", "enabled" FROM "LinearConnection" WHERE "id" = ${connection.id} FOR UPDATE`;

      const locked = lockedRows[0];
      if (!locked || !locked.enabled || locked.linearOrgId !== expectedLinearOrgId) {
        return { staleConnection: true as const };
      }

      const existingConflict = await tx.linearProjectMapping.findFirst({
        where: {
          connectionId: connection.id,
          scopeKey,
          projectId: { not: project.id },
        },
        select: { id: true },
      });
      if (existingConflict) {
        return { duplicateScope: true as const };
      }

      const mapping = await tx.linearProjectMapping.upsert({
        where: { projectId: project.id },
        create: {
          connectionId: connection.id,
          projectId: project.id,
          linearTeamId: resolvedTeam.id,
          linearTeamKey: resolvedTeam.key,
          linearTeamName: resolvedTeam.name,
          linearProjectId: resolvedLinearProject?.id ?? null,
          linearProjectName: resolvedLinearProject?.name ?? null,
          scopeKey,
          syncEnabled: data.syncEnabled ?? true,
          syncComments: data.syncComments ?? true,
        },
        update: {
          connectionId: connection.id,
          linearTeamId: resolvedTeam.id,
          linearTeamKey: resolvedTeam.key,
          linearTeamName: resolvedTeam.name,
          linearProjectId: resolvedLinearProject?.id ?? null,
          linearProjectName: resolvedLinearProject?.name ?? null,
          scopeKey,
          syncEnabled: data.syncEnabled ?? true,
          syncComments: data.syncComments ?? true,
          lastSyncError: null,
        },
      });
      return { mapping };
    });

    if ("staleConnection" in result) {
      return NextResponse.json(
        { error: "The organisation's Linear connection changed while saving. Reload teams and try again." },
        { status: 409 },
      );
    }
    if ("duplicateScope" in result) {
      return buildConflictResponse();
    }
    return NextResponse.json({ mapping: result.mapping });
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      return buildConflictResponse();
    }
    throw err;
  }
}

/**
 * DELETE /api/linear/project-mapping?projectId=<id>
 * Removes the Linear mapping for a Ziki project without touching existing issues.
 */
export async function DELETE(request: NextRequest) {
  const projectId = request.nextUrl.searchParams.get("projectId")?.trim();
  if (!projectId) {
    return NextResponse.json({ error: "projectId is required." }, { status: 400 });
  }

  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { id: true, organisationId: true },
  });
  if (!project) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }

  const authResult = await requireLinearOrgAdmin(project.organisationId);
  if (!authResult.ok) return authResult.response;

  await prisma.linearProjectMapping.deleteMany({ where: { projectId: project.id } });
  return NextResponse.json({ ok: true });
}
