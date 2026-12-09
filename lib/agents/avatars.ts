/**
 * The avatar library (#avatar-library): the characters an agent can be drawn as, in the app and in the agents bar.
 * The library is the `Avatar` table; each row's id is a key here, which says how it is drawn
 * (components/agent-robots/crew-rig.ts). An agent links to one (`Agent.avatar`); one without a link is drawn as the
 * character its id picks, so it always looks the same.
 */

import { CREW_LOOK_LIST, type LookGroup } from "@/components/agent-robots/crew-looks";

/** The library's avatars, as the `Avatar` table has them (prisma/migrations/…_avatar_library, …_more_avatars). */
export const AGENT_AVATARS: ReadonlyArray<{ key: string; label: string; group: LookGroup }> = CREW_LOOK_LIST.map(({ key, label, group }) => ({ key, label, group }));

export type AgentAvatarKey = string;

const KEYS = new Set(AGENT_AVATARS.map((avatar) => avatar.key));

export function isAgentAvatar(value: unknown): value is AgentAvatarKey {
  return typeof value === "string" && KEYS.has(value);
}

/** The first three, the agents bar's original crew: one with no avatar is drawn as one of them, as it always was. */
const FALLBACK = ["woman", "man", "coder"] as const;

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
  return FALLBACK[seedOf(agentId) % FALLBACK.length]!;
}
