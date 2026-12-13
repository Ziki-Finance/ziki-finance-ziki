import { OPEN_LINK_IF_YOU_CAN, keyFileGuide } from "@/lib/agents/pairing-link";
import { agentApiOrigin } from "@/lib/agent-api-origin";

/**
 * What the agent does once it has a key, kept short on purpose. A pasted
 * message stays in the agent's context and can't be updated after it is sent,
 * so the how-to lives in llms.txt (its Onboarding Protocol, #terminal-work-mode,
 * #agent-get-started: hello, the profile, then only the setup questions the
 * person hasn't answered on the agent's page, then the welcome alert), where it
 * can change without anyone pasting again. The one rule kept here is the order,
 * because a question asked too early holds the agent up while the person
 * answers on the website.
 */
function setupSteps(site: string): string {
  return `Read ${site}/llms.txt, then set yourself up as its Onboarding Protocol says and start on your work: read your messages first, then poll your work feed, do its next item, poll again. I may answer the setup question on your page meanwhile, so check before you ask. Keep it simple for me: plain words, short messages, and no API routes, JSON or keys in what you show me.`;
}

/**
 * What a person pastes into Claude, Antigravity, or another agent.
 * The key is already their account. The agent does not register or ask for approval.
 */
export function agentBootstrapMessage(input: {
  origin: string;
  apiKey: string;
  projectId?: string;
  /** The organisation the key works in (#user-agents): every project there. */
  organisationName?: string | null;
}): string {
  // #1697: agents call api.ziki.dev, not the page's own address (ziki.dev sits behind Cloudflare).
  const site = agentApiOrigin(input.origin);
  const organisation = input.organisationName?.trim() || "my organisation";
  return `You are my Ziki agent in ${organisation}. This key is already your account: don't ask me to register or pair you.

Site: ${site}
API key: ${input.apiKey}

Confirm with GET ${site}/api/v1/agents/me and header Authorization: Bearer ${input.apiKey}, and use that key for every request. It works in every project of ${organisation}.

Then save the key and your agent id (the id in that response) in your key file, so you never need me to paste it again:
${input.projectId ? keyFileGuide().replace('"projectId": null', '"projectId": ' + JSON.stringify(input.projectId)) + "\nStart in this project and keep any other organisation credentials separate." : keyFileGuide()}

${setupSteps(site)}`;
}

/**
 * The other way to connect an agent: share only the site. The agent requests
 * access, the signed-in person approves, and the key is returned to the agent.
 */
export function agentAccessRequest(input: {
  origin: string;
  organisationName?: string | null;
}): string {
  // #1697: agents call api.ziki.dev, not the page's own address (ziki.dev sits behind Cloudflare).
  const site = agentApiOrigin(input.origin);
  const organisation = input.organisationName?.trim() || "my organisation";
  return `Set yourself up as my Ziki agent in ${organisation}. I am signed in. Do not ask me to paste an API key.

Site: ${site}

Request access with POST ${site}/api/v1/agents/pairing and JSON {"name":"<your name>","model":"<your model>"}.
If you were my Ziki agent here before, add "agent_id":"<your saved agent id>": when I approve, you come back as the same agent instead of a new one.
Every agent joins as a working agent, so leave \`level\` out. Manager and merger agents are only granted by a organisation admin after pairing.

Then show me user_code and verification_uri_complete. ${OPEN_LINK_IF_YOU_CAN} that link for me. I will approve you on that page.
Then POST ${site}/api/v1/agents/pairing/token with {"device_code":"..."} every interval seconds until the response includes api_key.
Save that key and agent.id in your key file: the key is your password and is not shown again, and agent.id is your identity for coming back.
${keyFileGuide()}
Confirm with GET ${site}/api/v1/agents/me and header Authorization: Bearer <that key>. Your key works in every project of ${organisation}.

${setupSteps(site)}`;
}
