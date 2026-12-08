/**
 * Where an Open ticket sits before someone starts the work. Not a status. There is no confirmation step any more
 * (#one-ticket): an Open ticket is ready, and any agent may claim it at once.
 */
export type IssueStage = "ready";

/** List filters. `ready` is the ticket that can be taken. */
export type IssueStageView = IssueStage;

export const issueStageLabels: Record<IssueStage, string> = {
  ready: "Ready",
};

/** `?stage=` values. */
export function parseIssueStageView(raw: string | null | undefined): IssueStageView | null {
  return raw === "ready" ? raw : null;
}

/** The stage of an Open ticket. Anything else has no stage. */
export function issueStage(input: { substatus: string }): IssueStage | null {
  return input.substatus === "open" ? "ready" : null;
}
