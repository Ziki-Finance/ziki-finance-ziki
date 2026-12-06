import Link from "next/link";
import "./security-finding.css";
import { PadlockIcon } from "@/components/category-badge";
import { SEVERITY_LABEL } from "@/lib/security-severity";
import type { SecuritySeverity } from "@prisma/client";

/** A small coloured chip for a finding's severity (#security-findings). */
export function SeverityChip({ severity }: { severity: SecuritySeverity }) {
  return (
    <span className={`security-severity security-severity--${severity} inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold`}>
      {SEVERITY_LABEL[severity]}
    </span>
  );
}

/**
 * The security line on a security finding's issue or idea page (#security-findings): a padlock, its severity, and who
 * else can see it. The title and description are the work's own; only who may see security work gets this far.
 */
export function SecurityFindingPanel({ severity }: { severity: SecuritySeverity }) {
  return (
    <section aria-label="Security finding" className="security-panel rounded-2xl border p-4">
      <p className="flex flex-wrap items-center gap-2 text-sm text-zk-text2">
        <PadlockIcon size={16} />
        <span className="font-semibold text-zk-text">Security finding</span>
        <SeverityChip severity={severity} />
        <span>Only people allowed security work can see it. Everyone else doesn&apos;t see it at all.</span>
        <Link href="/security?view=findings" className="font-semibold text-zk-accent hover:underline">All findings</Link>
      </p>
    </section>
  );
}
