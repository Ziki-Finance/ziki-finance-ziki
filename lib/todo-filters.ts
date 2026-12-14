import type { ReproductionResult, TicketDomain, TicketSeverity } from "@prisma/client";
import { PRIORITY_LABELS } from "@/lib/priority";
import {
  DOMAIN_LABELS, DOMAINS, REPRODUCTION_LABELS, REPRODUCTION_RESULTS, SEVERITIES, SEVERITY_LABELS, TRIAGE_PRIORITIES, TRIAGE_PRIORITY_LEVEL, TRIAGE_STATUS_LABELS, TRIAGE_STATUSES, triagePriorityOf,
} from "@/lib/triage-labels";

/**
 * Todo's filters: whether a ticket is triaged, what triage set on it, and whether it was reproduced. Each is a query
 * parameter of its own name with the values picked, comma-separated: a ticket matches any of one filter's values, and
 * every filter that has some.
 */
export const TODO_FILTER_KEYS = ["triage", "priority", "severity", "domain", "reproduction", "type"] as const;
export type TodoFilterKey = (typeof TODO_FILTER_KEYS)[number];
export type TodoFilters = Partial<Record<TodoFilterKey, string[]>>;

/** The value that stands for a ticket with nothing set. */
export const NOT_SET = "none";

export const TODO_FILTER_LABELS: Record<TodoFilterKey, string> = {
  triage: "Triage", type: "Type", priority: "Priority", severity: "Severity", domain: "Domain", reproduction: "Reproduction",
};

/** What the filters read from a ticket; `reproductions` starts with the latest. */
export type TodoTicket = {
  id: string;
  typeId: string | null;
  priority: number | null;
  severity: TicketSeverity | null;
  domain: TicketDomain | null;
  triagedAt: Date | null;
  reproductions: { result: ReproductionResult }[];
};

const VALUE: Record<TodoFilterKey, (ticket: TodoTicket) => string> = {
  triage: (ticket) => (ticket.triagedAt ? "triaged" : "pending"),
  type: (ticket) => ticket.typeId ?? NOT_SET,
  priority: (ticket) => triagePriorityOf(ticket.priority) ?? NOT_SET,
  severity: (ticket) => ticket.severity ?? NOT_SET,
  domain: (ticket) => ticket.domain ?? NOT_SET,
  reproduction: (ticket) => ticket.reproductions[0]?.result ?? NOT_SET,
};

/** Every value each filter takes, with its name, in the order listed. Types are the organisation's. */
export function todoFilterOptions(types: readonly { id: string; name: string }[]): Record<TodoFilterKey, { value: string; label: string }[]> {
  const notSet = { value: NOT_SET, label: "Not set" };
  return {
    triage: TRIAGE_STATUSES.map((value) => ({ value, label: TRIAGE_STATUS_LABELS[value] })),
    type: [...types.map((type) => ({ value: type.id, label: type.name })), notSet],
    priority: [...TRIAGE_PRIORITIES.map((value) => ({ value, label: PRIORITY_LABELS[TRIAGE_PRIORITY_LEVEL[value]] })), notSet],
    severity: [...SEVERITIES.map((value) => ({ value, label: SEVERITY_LABELS[value] })), notSet],
    domain: [...DOMAINS.map((value) => ({ value, label: DOMAIN_LABELS[value] })), notSet],
    reproduction: [...REPRODUCTION_RESULTS.map((value) => ({ value, label: REPRODUCTION_LABELS[value] })), { value: NOT_SET, label: "Not tried yet" }],
  };
}

/** The filters in a page's query, unknown values left out. */
export function parseTodoFilters(read: (key: TodoFilterKey) => string | undefined, options: ReturnType<typeof todoFilterOptions>): TodoFilters {
  return Object.fromEntries(TODO_FILTER_KEYS.flatMap((key) => {
    const picked = read(key)?.split(",") ?? [];
    const values = options[key].map(({ value }) => value).filter((value) => picked.includes(value));
    return values.length ? [[key, values]] : [];
  }));
}

/** The filters with one value added, or taken out when it was there. */
export function toggleTodoFilter(filters: TodoFilters, key: TodoFilterKey, value: string): TodoFilters {
  const values = filters[key] ?? [];
  const next = values.includes(value) ? values.filter((item) => item !== value) : [...values, value];
  return Object.fromEntries(Object.entries({ ...filters, [key]: next }).filter(([, picked]) => picked.length > 0));
}

/** The filters as query parameters. */
export function todoFilterParams(filters: TodoFilters): Record<string, string> {
  return Object.fromEntries(Object.entries(filters).map(([key, values]) => [key, values.join(",")]));
}

/**
 * The tickets that match every filter, and how many each value would list: those that match the other filters and have
 * that value.
 */
export function filterTodo(tickets: readonly TodoTicket[], filters: TodoFilters): { ids: string[]; counts: Record<TodoFilterKey, Map<string, number>> } {
  const counts = Object.fromEntries(TODO_FILTER_KEYS.map((key) => [key, new Map<string, number>()])) as Record<TodoFilterKey, Map<string, number>>;
  const ids: string[] = [];
  for (const ticket of tickets) {
    const missed = TODO_FILTER_KEYS.filter((key) => filters[key] && !filters[key].includes(VALUE[key](ticket)));
    if (missed.length === 0) ids.push(ticket.id);
    for (const key of TODO_FILTER_KEYS) {
      if (missed.some((other) => other !== key)) continue;
      const value = VALUE[key](ticket);
      counts[key].set(value, (counts[key].get(value) ?? 0) + 1);
    }
  }
  return { ids, counts };
}
