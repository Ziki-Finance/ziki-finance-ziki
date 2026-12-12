import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Button } from "@/components/ui/button";

export function ApprovalButton({ children = "Approve", className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <Button type="button" className={`h-8! px-3! text-xs! ${className}`} {...props}>{children}</Button>;
}

export function ApprovalCard({ children, actions, label = "Ticket approval" }: {
  children: ReactNode;
  actions?: ReactNode;
  label?: string;
}) {
  return (
    <section aria-label={label} className="flex flex-col gap-2.5 rounded-panel border border-zk-border bg-zk-surface px-4 py-3.5 text-sm wrap-anywhere">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-bold uppercase tracking-[0.08em] text-zk-muted">Approval</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}
