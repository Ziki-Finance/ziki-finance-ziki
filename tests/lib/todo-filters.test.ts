import { describe, expect, it } from "vitest";
import { filterTodo, parseTodoFilters, todoFilterOptions, todoFilterParams, toggleTodoFilter, type TodoTicket } from "@/lib/todo-filters";

const ticket = (id: string, set: Partial<TodoTicket> = {}): TodoTicket =>
  ({ id, typeId: null, priority: null, severity: null, domain: null, triagedAt: null, reproductions: [], ...set });

describe("Todo's filters", () => {
  const tickets = [
    ticket("bug-high", { typeId: "bug", priority: 4, severity: "major", triagedAt: new Date(), reproductions: [{ result: "reproduced" }, { result: "not_reproduced" }] }),
    ticket("bug-low", { typeId: "bug", priority: 2, severity: "minor", domain: "ux", triagedAt: new Date(), reproductions: [{ result: "not_reproduced" }] }),
    ticket("feature-high", { typeId: "feature", priority: 4, severity: "major", triagedAt: new Date() }),
    ticket("new"),
  ];

  it("lists what matches every filter, with the latest reproduction as the ticket's", () => {
    expect(filterTodo(tickets, {}).ids).toHaveLength(4);
    expect(filterTodo(tickets, { type: ["bug"], priority: ["high"] }).ids).toEqual(["bug-high"]);
    expect(filterTodo(tickets, { reproduction: ["not_reproduced"] }).ids).toEqual(["bug-low"]);
    expect(filterTodo(tickets, { severity: ["none"] }).ids).toEqual(["new"]);
    expect(filterTodo(tickets, { severity: ["minor", "none"] }).ids).toEqual(["bug-low", "new"]);
  });

  it("counts each value as the list it would open, keeping the other filters", () => {
    const { counts } = filterTodo(tickets, { type: ["bug"], priority: ["high"] });
    expect(Object.fromEntries(counts.priority)).toEqual({ high: 1, low: 1 });
    expect(Object.fromEntries(counts.type)).toEqual({ bug: 1, feature: 1 });
    expect(Object.fromEntries(counts.severity)).toEqual({ major: 1 });
  });

  it("adds and takes out values, and reads its own query back without unknown values", () => {
    const options = todoFilterOptions([{ id: "bug", name: "Bug" }]);
    const picked = toggleTodoFilter(toggleTodoFilter({ type: ["bug"] }, "priority", "high"), "priority", "low");
    const query = todoFilterParams(picked);
    expect(query).toEqual({ type: "bug", priority: "high,low" });
    expect(parseTodoFilters((key) => (key === "type" ? "bug,gone" : query[key]), options)).toEqual(picked);
    expect(toggleTodoFilter({ type: ["bug"] }, "type", "bug")).toEqual({});
  });
});
