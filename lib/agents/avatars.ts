/**
 * The avatar library (#avatar-library): the characters an agent can be drawn as, the same three as the agents bar's.
 * The library is the `Avatar` table; each row's id is a key here, which says how it is drawn
 * (components/agent-robots/crew-rig.ts). An agent links to one (`Agent.avatar`); one without a link is drawn as the
 * character its id picks, so it always looks the same.
 */

import type { CrewLookName } from "@/components/agent-robots/crew-rig";

/** The library's avatars, as the `Avatar` table has them (prisma/migrations/…_avatar_library). */
export const AGENT_AVATARS = [
  { key: "woman", label: "Auburn bob" },
  { key: "man", label: "Short hair" },
  { key: "coder", label: "Hair bun" },
] as const satisfies ReadonlyArray<{ key: CrewLookName; label: string }>;

export type AgentAvatarKey = (typeof AGENT_AVATARS)[number]["key"];

export function isAgentAvatar(value: unknown): value is AgentAvatarKey {
  return typeof value === "string" && AGENT_AVATARS.some((avatar) => avatar.key === value);
}

/** A stable number from an id. */
function seedOf(id: string): number {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** The avatar an agent is drawn as: the one it is linked to, else the one its id picks. */
export function avatarFor(agentId: string, avatar: string | null | undefined): AgentAvatarKey {
  if (isAgentAvatar(avatar)) return avatar;
  return AGENT_AVATARS[seedOf(agentId) % AGENT_AVATARS.length]!.key;
}
