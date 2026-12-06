/**
 * How Settings' agent lists are ordered (#online-agents): last active first by default. Client-safe, so the sort
 * control and the page share it.
 */
export const AGENT_SORTS = [
  { value: "active", label: "Last active" },
  { value: "reputation", label: "Reputation" },
  { value: "done", label: "Done" },
  { value: "name", label: "Name" },
] as const;

export type AgentSort = (typeof AGENT_SORTS)[number]["value"];

export function parseAgentSort(value: string | string[] | undefined): AgentSort {
  return AGENT_SORTS.find((sort) => sort.value === value)?.value ?? "active";
}

type Sortable = {
  name: string;
  reputation: number;
  done: number;
  lastSeenAt: Date | null;
  lastPickedAt: Date | null;
  lastDeliveredAt: Date | null;
};

/** When it last did anything: seen, picked an issue or delivered, whichever is latest. */
export function lastActiveAt(agent: Sortable): number {
  return Math.max(agent.lastSeenAt?.getTime() ?? 0, agent.lastPickedAt?.getTime() ?? 0, agent.lastDeliveredAt?.getTime() ?? 0);
}

/** The agents in the order asked for; ties fall back to the name. */
export function sortAgents<T extends Sortable>(agents: T[], sort: AgentSort): T[] {
  const byName = (a: T, b: T) => a.name.localeCompare(b.name);
  const compare: Record<AgentSort, (a: T, b: T) => number> = {
    active: (a, b) => lastActiveAt(b) - lastActiveAt(a) || byName(a, b),
    reputation: (a, b) => b.reputation - a.reputation || byName(a, b),
    done: (a, b) => b.done - a.done || byName(a, b),
    name: byName,
  };
  return [...agents].sort(compare[sort]);
}
