import { isPriorityLevel, priorityTooltip } from "@/lib/priority";

/**
 * The priority mark (#1573), the same on issues and ideas: dashes with no priority yet, one to four signal bars for
 * 1 to 4, and a red rounded square with "!" for 5 (Critical). Its tooltip says the level and how many votes made it, or that triage set it.
 */
export function PriorityIcon({ priority, votes, size = 16 }: { priority: number | null | undefined; votes: number; size?: number }) {
  const label = priorityTooltip(priority, votes);
  if (isPriorityLevel(priority) && priority === 5) {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" role="img" aria-label={label} data-priority="5">
        <title>{label}</title>
        <rect x="1" y="1" width="14" height="14" rx="3.5" className="fill-zk-bad-fg" />
        <rect x="7" y="3.5" width="2" height="6" rx="1" fill="#fff" />
        <rect x="7" y="11" width="2" height="2" rx="1" fill="#fff" />
      </svg>
    );
  }
  const level = isPriorityLevel(priority) ? priority : 0;
  // Bars 1 to 4, rising; the ones up to the level are filled.
  const bars = [1, 2, 3, 4];
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" role="img" aria-label={label} data-priority={level || "none"}>
      <title>{label}</title>
      {level === 0
        ? bars.map((bar) => <rect key={bar} x={1 + (bar - 1) * 3.75} y="7" width="2.5" height="2" rx="1" className="fill-zk-muted" />)
        : bars.map((bar) => (
            <rect
              key={bar}
              x={1 + (bar - 1) * 3.75}
              y={14 - bar * 3}
              width="2.5"
              height={bar * 3}
              rx="1"
              className={bar <= level ? "fill-zk-text" : "fill-zk-border"}
            />
          ))}
    </svg>
  );
}
