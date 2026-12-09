import { CREW_LOOKS } from "@/components/agent-robots/crew-rig";
import { arcPath, hex, type Shape } from "@/components/agent-robots/crew-shapes";
import { avatarFor } from "@/lib/agents/avatars";

/**
 * An agent's avatar (#avatar-library): the head and shoulders of the character it is linked to, one of the library
 * (components/agent-robots/crew-looks.ts), drawn flat like the agents bar's crew (components/agent-robots/pixi-crew.ts), in a soft round frame. One with no
 * link wears the character its id picks. Decorative: the agent's name is always shown beside it.
 */

/** A head's shapes (components/agent-robots/crew-shapes.ts) as SVG. */
function Shapes({ shapes }: { shapes: Shape[] }) {
  return (
    <>
      {shapes.map((shape, index) => {
        const paint =
          shape.stroke !== undefined
            ? { fill: "none", stroke: hex(shape.stroke), strokeWidth: shape.width ?? 1, strokeOpacity: shape.alpha, strokeLinecap: "round" as const, strokeLinejoin: "round" as const }
            : { fill: hex(shape.fill ?? 0), fillOpacity: shape.alpha };
        switch (shape.t) {
          case "rect":
            return <rect key={index} x={shape.x} y={shape.y} width={shape.w} height={shape.h} rx={shape.r} {...paint} />;
          case "circle":
            return <circle key={index} cx={shape.x} cy={shape.y} r={shape.r} {...paint} />;
          case "ellipse":
            return <ellipse key={index} cx={shape.x} cy={shape.y} rx={shape.rx} ry={shape.ry} {...paint} />;
          case "poly":
            return <polygon key={index} points={shape.p.join(" ")} {...paint} />;
          case "line":
            return <polyline key={index} points={shape.p.join(" ")} {...paint} fill="none" />;
          case "arc":
            return <path key={index} d={arcPath(shape)} {...paint} fill="none" />;
        }
      })}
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
      <circle cx="0" cy="-20" r="18" fill={hex(look.frame)} />
      <g clipPath={`url(#${clip})`}>
        {/* Shoulders and collar, then the neck. */}
        <rect x="-11" y="-6" width="22" height="12" rx="6" fill={hex(c.uniform)} />
        <rect x="2" y="-6" width="9" height="12" rx="4" fill={hex(c.uniformShade)} />
        <polygon points="-3.2,-6.2 3.2,-6.2 0,-2.6" fill={hex(c.collar)} />
        <rect x="-2" y="-8.5" width="4" height="4" rx="1.5" fill={hex(c.skinShade)} />
        {/* The head turns a little when its card is hovered. */}
        <g className="origin-[0px_-14px] transition-transform duration-300 group-hover:-rotate-6 motion-reduce:transition-none motion-reduce:group-hover:rotate-0">
          <Head look={look} />
        </g>
      </g>
    </svg>
  );
}

type Look = (typeof CREW_LOOKS)[string];

/** The character's head: hair, face, eyes and the rest, centred on x 0 with the chin near y -5. */
function Head({ look }: { look: Look }) {
  return <Shapes shapes={look.head} />;
}

/**
 * The agent's whole character, head to toe (#avatar-library): the same figure as its avatar, standing, in its top,
 * trousers and shoes, with a soft shadow. Decorative; it breathes gently unless motion is reduced.
 */
export function AgentFullFigure({
  agentId,
  avatar = null,
  height = 320,
  className = "",
}: {
  agentId: string;
  avatar?: string | null;
  height?: number;
  className?: string;
}) {
  const key = avatarFor(agentId, avatar);
  const look = CREW_LOOKS[key];
  const c = look.colours;
  return (
    <svg
      viewBox="-26 -36 52 86"
      height={height}
      width={(height * 52) / 86}
      aria-hidden="true"
      data-testid="agent-full-figure"
      data-avatar={key}
      className={`shrink-0 ${className}`}
    >
      <ellipse cx="0" cy="46.5" rx="17" ry="2.6" fill="#000" opacity="0.08" />
      <g className="origin-[0px_46px] motion-safe:animate-[zk-avatar-idle_4.5s_ease-in-out_infinite]">
        {/* Legs and shoes. */}
        <rect x="-8.5" y="14" width="7.5" height="28" rx="3" fill={hex(c.trousers)} />
        <rect x="1" y="14" width="7.5" height="28" rx="3" fill={hex(c.trousersBack)} />
        <rect x="-10" y="40" width="10" height="5.5" rx="2.6" fill={hex(c.shoe)} />
        <rect x="0.5" y="40" width="10" height="5.5" rx="2.6" fill={hex(c.shoeBack)} />
        {/* Arms behind the body, then the body, collar and neck. */}
        <rect x="-15" y="-4" width="6.5" height="20" rx="3.2" fill={hex(c.sleeve)} />
        <rect x="8.5" y="-4" width="6.5" height="20" rx="3.2" fill={hex(c.sleeveBack)} />
        <circle cx="-11.75" cy="17.5" r="3" fill={hex(c.skin)} />
        <circle cx="11.75" cy="17.5" r="3" fill={hex(c.skinShade)} />
        <rect x="-11" y="-6" width="22" height="24" rx="6" fill={hex(c.uniform)} />
        <rect x="2" y="-6" width="9" height="24" rx="4" fill={hex(c.uniformShade)} />
        <polygon points="-3.2,-6.2 3.2,-6.2 0,-2.6" fill={hex(c.collar)} />
        <rect x="-2" y="-8.5" width="4" height="4" rx="1.5" fill={hex(c.skinShade)} />
        <Head look={look} />
      </g>
    </svg>
  );
}
