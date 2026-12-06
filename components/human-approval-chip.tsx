import { humanApprovalLabel, type HumanApprovalKindValue } from "@/lib/human-approval-defaults";

/**
 * The one label a held idea or issue shows (#human-approval-gate): "Needs human approval · Design change". The owner
 * asked for it so a held idea plainly blocks; it is the only gate label, not a status.
 */
export function HumanApprovalChip({ kind, className = "" }: { kind: HumanApprovalKindValue; className?: string }) {
  return (
    <span className={`inline-flex shrink-0 items-center rounded-full bg-zk-warn-bg px-2 py-0.5 text-[11.5px] font-semibold text-zk-warn-fg ${className}`}>
      {humanApprovalLabel(kind)}
    </span>
  );
}
