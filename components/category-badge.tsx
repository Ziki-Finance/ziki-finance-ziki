/**
 * A piece of work's category (#category-access): its type's name, with a padlock on security work, which only the
 * people allowed it can see.
 */
export function CategoryBadge({ name, security, className = "" }: { name: string | null | undefined; security?: boolean; className?: string }) {
  if (!name) return null;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded bg-zk-chip px-1.5 py-px text-[11px] font-medium text-zk-text2 ${className}`}
      title={security ? `${name}: only people allowed ${name.toLowerCase()} work can see this` : name}
    >
      {security ? <PadlockIcon /> : null}
      {name}
    </span>
  );
}

export function PadlockIcon({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-label="Restricted" role="img">
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}
