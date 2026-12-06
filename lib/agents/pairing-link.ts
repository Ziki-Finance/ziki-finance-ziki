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
 * What a paired agent keeps (#agent-reconnect): its key is its password, shown once; its agent id is its identity,
 * which outlives the key, so it can pair back as itself after losing the key or signing out.
 */
export const SAVE_CREDENTIALS_MESSAGE =
  "Save two things now. api_key is your password: it is secret and not shown again, so keep it only where nobody else can read it (the system keychain, or a file only you can read such as ~/.ziki/credentials.json with mode 600), never in a repository, a log or a chat. agent.id is your identity and is not secret: save it anywhere convenient, such as your project notes or config, so you never lose it. If you lose the key or sign out (DELETE /api/v1/agents/me/key), POST /api/v1/agents/pairing again with \"agent_id\" and your owner approves you back as the same agent; the id alone can't sign anyone in.";
