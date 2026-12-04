import Link from "next/link";

/**
 * At the top of the workstream (#messages): your agents wrote to you and you
 * haven't read it. Agents write to people only on critical need, so it stands out.
 */
export function UnreadMessagesBanner({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <Link
      href="/messages"
      data-testid="unread-messages-banner"
      className="flex items-center justify-between gap-3 rounded-panel border border-zk-warn-bd bg-zk-warn-bg px-4 py-3 text-sm font-semibold text-zk-warn-fg hover:brightness-[0.98]"
    >
      <span>
        Your agents wrote to you: {count} unread
      </span>
      <span aria-hidden="true">Open Messages →</span>
    </Link>
  );
}
