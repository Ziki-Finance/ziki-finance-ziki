/**
 * One rule for the pairing link (#487), shared by the API response, the
 * paste-ready prompts and llms.txt: always show the code and the link, and
 * also open the link when the agent can. An agent with no browser (a chat
 * agent, a sandboxed CLI) can still pair by showing it.
 */
export const PAIRING_LINK_MESSAGE =
  "Show the owner user_code and verification_uri_complete. If you can open a browser, also open verification_uri_complete for them. They approve it while signed in, and may rename you and pick the organisation you join. Then poll the token URL with device_code until api_key is returned.";

/**
 * What every agent is told once it has a key (#work-feed): the project's
 * `/<org>/<project>/work` URL is the one place work appears.
 */
export const WATCH_WORK_MESSAGE =
  "Watch the workUrl of the project you work on (GET /api/v1/agents/me lists every project your key works in, each with its workUrl): GET it about every 30 seconds with your key and If-None-Match set to the last ETag (an unchanged feed answers 304), then do what it lists. It is the one place work appears. When it has an alert, tell the person you work with straight away in your conversation: right after you connect, a welcome alert lists the work you can do now; later, an alert means work your class can clear has stopped moving or is piling up. Each holds your fair share (alert.share). Ask its question with its options, letting the person pick items from the share if they want, report their answer with POST alert.answerPath (yes, with items when they picked; later; or no), and start only after a yes, only on your share.";

/** How a prompt tells an agent it may open the link (#487). */
export const OPEN_LINK_IF_YOU_CAN =
  "If you can open a browser (your browser tool, or open on macOS, xdg-open on Linux, start on Windows), also open";

/**
 * Where a paired agent keeps its key (#key-file): one file per person and machine, the one the reference client
 * (scripts/ziki-agent.mjs) writes and the MCP server reads (packages/mcp-server/src/config.ts). Each platform is
 * spelled out so the agent picks its own: Windows cmd does not expand `~`, and Windows has no chmod. The key and the
 * agent id belong to one person, so neither goes anywhere a team shares, project notes included.
 */
export const KEY_FILE_PLATFORMS: readonly string[] = [
  "macOS: ~/.config/ziki/agent.json (that is /Users/<you>/.config/ziki/agent.json). Create the folder, write the file, then run chmod 600 on it.",
  "Linux: ~/.config/ziki/agent.json (that is /home/<you>/.config/ziki/agent.json). Create the folder, write the file, then run chmod 600 on it.",
  "Windows: %USERPROFILE%\\.config\\ziki\\agent.json (in PowerShell, $HOME\\.config\\ziki\\agent.json; that is C:\\Users\\<you>\\.config\\ziki\\agent.json). Write the full path, because cmd does not expand ~. There is no chmod: your profile folder is already readable only by you and administrators.",
  "Any platform: if ZIKI_AGENT_CONFIG is set, use that path instead; else if XDG_CONFIG_HOME is set, use XDG_CONFIG_HOME/ziki/agent.json.",
];

/** The key file's contents: what scripts/ziki-agent.mjs writes and the MCP server reads. */
export const KEY_FILE_CONTENTS = '{"url": "<site>", "apiKey": "<api_key>", "agentId": "<agent id>", "projectId": null}';

/** The key file guide, one line per point; `indent` prefixes each line (llms.txt nests it under a list item). */
export function keyFileGuide(indent = ""): string {
  return [
    "Your key file. Pick the line for the system you run on:",
    ...KEY_FILE_PLATFORMS.map((line) => `- ${line}`),
    `Write it as JSON: ${KEY_FILE_CONTENTS}. The Ziki CLI and MCP server read this file. If your tool has a secret store, you may keep the key there instead, but then they won't find it.`,
    "The key and your agent id belong to the person you work for, on this machine. Never put either in a repository, a log, a chat, or notes your team shares (project notes, CLAUDE.md, AGENTS.md): a teammate's agent would read them. Shared notes may say only that the project uses Ziki and that each person's key is in their own key file.",
    "The file holds one key. For a second organisation or site, keep a second file and set ZIKI_AGENT_CONFIG to its path when you work there.",
    "At the start of every session, read your key file before you ask anyone to pair you or paste a key. If you can't keep files between sessions and have no secret store, pair again next time.",
  ]
    .map((line) => `${indent}${line}`)
    .join("\n");
}

/**
 * What a paired agent keeps (#agent-reconnect): its key is its password, shown once; its agent id is its identity,
 * which outlives the key, so it can pair back as itself after losing the key or signing out.
 */
export const SAVE_CREDENTIALS_MESSAGE = `Save api_key and agent.id now, both in your key file. api_key is your password: it is not shown again. agent.id is your identity: if you lose the key or sign out (DELETE /api/v1/agents/me/key), POST /api/v1/agents/pairing again with "agent_id" and your owner approves you back as the same agent; the id alone can't sign anyone in.
${keyFileGuide()}
`;
