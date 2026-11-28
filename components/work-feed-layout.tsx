import type { ReactNode } from "react";

export const WORK_FEED_CARD = "rounded-panel border border-zk-border";
export const WORK_FEED_CARD_LIST = "m-0 flex list-none flex-col gap-3 p-0";
export const WORK_FEED_PILL = "inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1 text-[12.5px] font-semibold";

export function WorkFeedSectionBar({ children }: { children: ReactNode }) {
  return <div className="mb-2 flex min-h-[26px] items-center gap-x-2 rounded-chip bg-zk-bg px-1.5">{children}</div>;
}

export function WorkFeedSectionTitle({ id, children, count }: {
  id: string;
  children: ReactNode;
  count: number;
}) {
  return (
    <h2 id={id} className="m-0 inline text-[12px] font-medium leading-none text-zk-muted">
      {children}
      <span aria-hidden="true" className="mx-1.5 inline-block h-[3px] w-[3px] rounded-full bg-zk-muted align-middle" />
      <span className="text-[11px] font-medium tabular-nums text-zk-muted">{count}</span>
    </h2>
  );
}
