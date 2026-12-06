export type RejectedIdea = {
  id: string;
  number: number;
  title: string;
  summary: string | null;
  rationale: string | null;
  typeName: string | null;
  reporterName: string | null;
  createdAt: Date;
  /** Why it was rejected: the manager's reason or the reviewer's note (#jev-review). */
  rejectReason: string | null;
  status: "rejected" | "archived";
  rejectedAt: Date | null;
  rejectedBy: string | null;
  archivedAt: Date | null;
  archivedBy: string | null;
  archiveReason: string | null;
};

export type RejectedIdeasResult =
  | { ok: true; items: RejectedIdea[]; total: number; page: number; totalPages: number; from: number; to: number }
  | { ok: false };
