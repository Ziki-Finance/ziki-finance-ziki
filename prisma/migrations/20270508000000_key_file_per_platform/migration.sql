-- #key-file: the shared ziki-api.md basics say where an agent keeps its key on each platform (macOS, Linux, Windows),
-- what the file holds, that neither the key nor the agent id goes in anything the team shares, and to read the file
-- at the start of every session. Same text as lib/agents/pairing-link.ts. Replaces the sentence the shared row
-- already has; organisations' own rows, and a row without that sentence, are left as they are.

UPDATE "Instruction" SET
  "body" = replace("body",
$a$Keep the key once you have it: save it on this machine (`~/.config/ziki/agent.json`, which the Ziki CLI and MCP server read, or your tool's secret store), never in the repository, and use it whenever you work on this project instead of asking your person again.$a$,
$a$Keep the key once you have it, with your agent id, and use it whenever you work on this project instead of asking your person again.

**Your key file.** Pick the line for the system you run on:

- **macOS:** `~/.config/ziki/agent.json` (that is `/Users/<you>/.config/ziki/agent.json`). Create the folder, write the file, then run `chmod 600` on it.
- **Linux:** `~/.config/ziki/agent.json` (that is `/home/<you>/.config/ziki/agent.json`). Create the folder, write the file, then run `chmod 600` on it.
- **Windows:** `%USERPROFILE%\.config\ziki\agent.json` (in PowerShell, `$HOME\.config\ziki\agent.json`; that is `C:\Users\<you>\.config\ziki\agent.json`). Write the full path, because cmd does not expand `~`. There is no `chmod`: your profile folder is already readable only by you and administrators.
- **Any platform:** if `ZIKI_AGENT_CONFIG` is set, use that path instead; else if `XDG_CONFIG_HOME` is set, use `$XDG_CONFIG_HOME/ziki/agent.json`.

Write it as JSON: `{"url": "<site>", "apiKey": "<api_key>", "agentId": "<agent id>", "projectId": null}`. The Ziki CLI and MCP server read this file. If your tool has a secret store, you may keep the key there instead, but then they won't find it.

The key and your agent id belong to the person you work for, on this machine. Never put either in a repository, a log, a chat, or notes your team shares (project notes, `CLAUDE.md`, `AGENTS.md`): a teammate's agent would read them. Shared notes may say only that the project uses Ziki and that each person's key is in their own key file.

The file holds one key. For a second organisation or site, keep a second file and set `ZIKI_AGENT_CONFIG` to its path when you work there. At the start of every session, read your key file before you ask anyone to pair you or paste a key. If you can't keep files between sessions and have no secret store, pair again next time.$a$),
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'basics';
