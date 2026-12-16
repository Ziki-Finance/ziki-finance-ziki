/**
 * Settings' tabs (#project-settings), in order. Project notes every member sees; the rest are the project's own
 * settings, for the organisation's admins, each at `/<org>/<project>/settings/<id>`. There is no Agents tab: agents
 * are managed at /agents/mine.
 */
export const SETTINGS_TABS = [
  { id: "details", label: "Details", access: "admin" },
  { id: "notes", label: "Project notes", access: "member" },
  { id: "code", label: "Code", access: "admin" },
  { id: "integrations", label: "Integrations", access: "admin" },
  { id: "workflow", label: "Workflow", access: "admin" },
] as const;

export type SettingsTabAccess = (typeof SETTINGS_TABS)[number]["access"];
