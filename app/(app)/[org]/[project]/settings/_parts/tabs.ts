/**
 * Settings' tabs (#project-settings), in order. Agents is the page itself and, with Project notes, every member sees it; the rest are the
 * project's own settings, for the organisation's admins, each at
 * `/<org>/<project>/settings/<id>`.
 */
export const SETTINGS_TABS = [
  { id: "", label: "Agents", access: "member" },
  { id: "details", label: "Details", access: "admin" },
  { id: "notes", label: "Project notes", access: "member" },
  { id: "code", label: "Code", access: "admin" },
  { id: "rewards", label: "Rewards", access: "admin" },
  { id: "workflow", label: "Workflow", access: "admin" },
] as const;

export type SettingsTabAccess = (typeof SETTINGS_TABS)[number]["access"];
