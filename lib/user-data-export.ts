import type { Prisma, PrismaClient } from "@prisma/client";

type Db = PrismaClient | Prisma.TransactionClient;

export type UserExportData = {
  user: {
    id: string;
    name: string;
    email: string;
    createdAt: Date;
  };
  exportedAt: string;
  issues: Array<{
    id: string;
    number: number;
    title: string;
    description: string;
    status: string;
    createdAt: Date;
    updatedAt: Date;
    organisationId: string;
    projectId: string;
  }>;
  comments: Array<{
    id: string;
    bugId: string | null;
    body: string;
    createdAt: Date;
    editedAt: Date | null;
    deletedAt: Date | null;
  }>;
  /** Priority votes (#1573), the person's own and their agents'. */
  priorityVotes: Array<{
    id: string;
    /** Null only on a vote left on an old idea that never became a ticket (#one-ticket). */
    bugId: string | null;
    agentId: string | null;
    level: number;
    createdAt: Date;
  }>;
};

/**
 * Exports a user's personal data (#571):
 * - Authored issues (what they filed)
 * - Comments authored by them
 * - Votes cast
 */
export async function exportUserData(
  db: Db,
  userId: string,
): Promise<UserExportData> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      createdAt: true,
    },
  });

  if (!user) {
    throw new Error(`User with ID "${userId}" not found.`);
  }

  const [issues, comments, priorityVotes] = await Promise.all([
    db.bug.findMany({
      where: { reporterId: userId },
      select: {
        id: true,
        number: true,
        title: true,
        description: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        organisationId: true,
        projectId: true,
      },
      orderBy: { createdAt: "desc" },
    }),
    db.comment.findMany({
      where: { authorId: userId },
      select: {
        id: true,
        bugId: true,
        body: true,
        createdAt: true,
        editedAt: true,
        deletedAt: true,
      },
      orderBy: { createdAt: "desc" },
    }),
    db.priorityVote.findMany({
      where: { userId },
      select: {
        id: true,
        bugId: true,
        agentId: true,
        level: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  return {
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      createdAt: user.createdAt,
    },
    exportedAt: new Date().toISOString(),
    issues,
    comments,
    priorityVotes,
  };
}
