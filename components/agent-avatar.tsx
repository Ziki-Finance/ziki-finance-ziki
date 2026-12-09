import { CREW_LOOKS, type CrewColours } from "@/components/agent-robots/crew-rig";
import { avatarFor } from "@/lib/agents/avatars";

/**
 * An agent's avatar (#avatar-library): the head and shoulders of the character it is linked to, one of the three
 * of the agents bar, drawn flat like them (components/agent-robots/pixi-crew.ts), in a soft round frame. One with no
 * link wears the character its id picks. Decorative: the agent's name is always shown beside it.
 */

const hex = (colour: number) => `#${colour.toString(16).padStart(6, "0")}`;

/** The frame behind each character. */
const FRAME: Record<string, string> = { woman: "#dff3f6", man: "#fdf0d5", coder: "#e3f4e9" };

function Hair({ kind, c, part }: { kind: "bob" | "short" | "bun"; c: CrewColours; part: "behind" | "over" }) {
  const hair = hex(c.hair);
  const lit = hex(c.hairLit);
  if (kind === "bun") {
    return part === "behind" ? (
      <>
        <rect x="-10.5" y="-27.5" width="21" height="15" rx="8" fill={hair} />
        <circle cx="1" cy="-30.5" r="4.6" fill={hair} />
        <circle cx="-0.2" cy="-31.6" r="1.6" fill={lit} />
      </>
    ) : (
      <>
        <rect x="-10" y="-28.5" width="20" height="8.5" rx="4.2" fill={hair} />
        <polygon points="-10,-21 -10,-24 3,-24 9.5,-21.5" fill={hair} />
        <rect x="-4.5" y="-27.3" width="6.5" height="1.5" rx="0.75" fill={lit} />
      </>
    );
  }
  if (kind === "bob") {
    return part === "behind" ? (
      <rect x="-11.5" y="-27.5" width="23" height="24" rx="10" fill={hair} />
    ) : (
      <>
        <rect x="-10.5" y="-28.5" width="21" height="9" rx="4.5" fill={hair} />
        <polygon points="-10.5,-20 -10.5,-24 5,-24 -3,-18.5" fill={hair} />
        <rect x="-4" y="-27.2" width="7" height="1.6" rx="0.8" fill={lit} />
      </>
    );
  }
  return part === "behind" ? (
    <>
      <circle cx="-9.2" cy="-14.5" r="2.4" fill={hex(c.skinShade)} />
      <circle cx="9.2" cy="-14.5" r="2.4" fill={hex(c.skinShade)} />
    </>
  ) : (
    <>
      <rect x="-9.8" y="-28" width="19.6" height="9.5" rx="4.8" fill={hair} />
      <polygon points="-9.8,-20 -9.8,-23 9.8,-23 9.8,-20.5 0,-21.5" fill={hair} />
      <rect x="-9.6" y="-21" width="1.8" height="5" fill={hair} />
      <rect x="7.8" y="-21" width="1.8" height="5" fill={hair} />
      <rect x="-3.2" y="-28" width="1" height="5" fill={lit} />
      <rect x="0" y="-27" width="6" height="1.4" rx="0.7" fill={lit} />
    </>
  );
}

export function AgentAvatar({
  agentId,
  avatar = null,
  size = 48,
  className = "",
}: {
  agentId: string;
  /** The avatar it is linked to (`Agent.avatar`); null or unknown falls back to the one its id picks. */
  avatar?: string | null;
  size?: number;
  className?: string;
}) {
  const key = avatarFor(agentId, avatar);
  const look = CREW_LOOKS[key];
  const c = look.colours;
  const brow = look.hair === "short" ? 1.6 : 1.2;
  const clip = `agent-avatar-${key}`;
  return (
    <svg
      viewBox="-18 -38 36 36"
      width={size}
      height={size}
      aria-hidden="true"
      data-testid="agent-avatar"
      data-avatar={key}
      className={`shrink-0 rounded-full ${className}`}
    >
      <defs>
        <clipPath id={clip}>
          <circle cx="0" cy="-20" r="18" />
        </clipPath>
      </defs>
      <circle cx="0" cy="-20" r="18" fill={FRAME[key]} />
      <g clipPath={`url(#${clip})`}>
        {/* Shoulders and collar, then the neck. */}
        <rect x="-11" y="-6" width="22" height="12" rx="6" fill={hex(c.uniform)} />
        <rect x="2" y="-6" width="9" height="12" rx="4" fill={hex(c.uniformShade)} />
        <polygon points="-3.2,-6.2 3.2,-6.2 0,-2.6" fill={hex(c.collar)} />
        <rect x="-2" y="-8.5" width="4" height="4" rx="1.5" fill={hex(c.skinShade)} />
        {/* The head turns a little when its card is hovered. */}
        <g className="origin-[0px_-14px] transition-transform duration-300 group-hover:-rotate-6 motion-reduce:transition-none motion-reduce:group-hover:rotate-0">
          <Hair kind={look.hair} c={c} part="behind" />
          <rect x="-9" y="-25" width="18" height="20" rx="8.5" fill={hex(c.skin)} />
          <Hair kind={look.hair} c={c} part="over" />
          <ellipse cx="-2.6" cy="-14" rx="2.7" ry="3.2" fill="#fff" />
          <ellipse cx="4.4" cy="-14" rx="2.7" ry="3.2" fill="#fff" />
          <circle cx="-1.8" cy="-13.6" r="1.55" fill={hex(c.eye)} />
          <circle cx="5.2" cy="-13.6" r="1.55" fill={hex(c.eye)} />
          <circle cx="-1.3" cy="-14.3" r="0.55" fill="#fff" />
          <circle cx="5.7" cy="-14.3" r="0.55" fill="#fff" />
          <rect x="-5" y="-18.8" width="4.2" height={brow} rx={brow / 2} fill={hex(c.hair)} />
          <rect x="2.3" y="-18.8" width="4.2" height={brow} rx={brow / 2} fill={hex(c.hair)} />
          <ellipse cx="1.6" cy="-11" rx="1.3" ry="1" fill={hex(c.skinShade)} />
          <circle cx="-5.8" cy="-10.5" r="1.5" fill={hex(c.blush)} opacity="0.35" />
          <circle cx="7.4" cy="-10.5" r="1.3" fill={hex(c.blush)} opacity="0.35" />
          <path d="M3.48 -8.51 A2 2 0 0 1 -0.28 -8.51" fill="none" stroke={hex(c.lips)} strokeWidth="1" strokeLinecap="round" />
        </g>
      </g>
    </svg>
  );
}
