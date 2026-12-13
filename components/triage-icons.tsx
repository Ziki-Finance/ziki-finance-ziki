import type { ReproductionResult, TicketDomain, TicketSeverity } from "@prisma/client";
import { PriorityIcon } from "@/components/priority-icon";
import { PILL_TONES, type PillTone } from "@/lib/pill-tones";
import { TRIAGE_PENDING_BADGE } from "@/lib/status-badge";
import { DOMAIN_LABELS, REPRODUCTION_LABELS, SEVERITY_LABELS, TRIAGE_PRIORITY_LEVEL, type TriagePriority } from "@/lib/triage-labels";

const TAG = TRIAGE_PENDING_BADGE.icon;
const SHIELD = "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z";
const BOLT = "M13 2 4 14h7l-1 8 9-12h-7l1-8z";
const SERVER = "M4 4h16v6H4zM4 14h16v6H4zM8 7h.01M8 17h.01";
const PAGE = "M14 2H6v20h12V6l-4-4zM14 2v4h4M9 13h6M9 17h6";

/** The usual types by name; any other, an organisation's own included, is a tag. */
const TYPE_ICONS: Record<string, string> = {
  bug: "M8 8a4 4 0 0 1 8 0M7 10h10v5a5 5 0 0 1-10 0zM12 10v10M3 13h4M17 13h4M4 6l3 4M20 6l-3 4M4 20l3.5-3M20 20l-3.5-3",
  feature: "M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2z",
  enhancement: "M3 17l6-6 4 4 8-8M15 7h6v6",
  documentation: PAGE,
  security: SHIELD,
  performance: BOLT,
  infrastructure: SERVER,
  test: "M9 3h6M10 3v6L5 19a1.5 1.5 0 0 0 1.4 2h11.2a1.5 1.5 0 0 0 1.4-2L14 9V3M7.5 15h9",
};

const DOMAIN_ICONS: Record<TicketDomain, string> = {
  security: SHIELD,
  performance: BOLT,
  infrastructure: SERVER,
  ux: "M3 4h18v16H3zM3 9h18M9 9v11",
};

const SEVERITY_ICON = "M12 3 2 20h20L12 3zM12 10v4M12 17h.01";
const SEVERITY_TONES: Record<TicketSeverity, PillTone> = { blocker: "red", major: "orange", minor: "yellow", trivial: "grey" };

const CIRCLE = "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z";
const REPRODUCTION_ICONS: Record<ReproductionResult, { path: string; tone: PillTone }> = {
  reproduced: { path: `${CIRCLE}M8 12l3 3 5-6`, tone: "red" },
  not_reproduced: { path: `${CIRCLE}M9 9l6 6M15 9l-6 6`, tone: "grey" },
  not_relevant: { path: `${CIRCLE}M8 12h8`, tone: "grey" },
};

/** One icon with its meaning on hover and for screen readers. */
function Icon({ label, path, tone }: { label: string; path: string; tone: PillTone }) {
  return (
    <span role="img" aria-label={label} title={label} className="inline-flex" style={{ color: PILL_TONES[tone].color }}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={path} />
      </svg>
    </span>
  );
}

/** A ticket's triage as icons, for the closed Triage card: type, priority, severity, domain and reproduction, those set. */
export function TriageIcons({ pending, type, priority, severity, domain, reproduction }: {
  pending: boolean;
  type: { name: string | null } | null;
  priority: TriagePriority | null;
  severity: TicketSeverity | null;
  domain: TicketDomain | null;
  reproduction: ReproductionResult | null;
}) {
  return (
    <span className="inline-flex items-center gap-2.5">
      {pending ? <Icon label={TRIAGE_PENDING_BADGE.label} path={TAG} tone={TRIAGE_PENDING_BADGE.tone} /> : (
        <>
          {type?.name ? <Icon label={`Type: ${type.name}`} path={TYPE_ICONS[type.name.toLowerCase()] ?? TAG} tone="blue" /> : null}
          {priority ? <PriorityIcon priority={TRIAGE_PRIORITY_LEVEL[priority]} votes={0} /> : null}
          {severity ? <Icon label={`Severity: ${SEVERITY_LABELS[severity]}`} path={SEVERITY_ICON} tone={SEVERITY_TONES[severity]} /> : null}
          {domain ? <Icon label={`Domain: ${DOMAIN_LABELS[domain]}`} path={DOMAIN_ICONS[domain]} tone="purple" /> : null}
        </>
      )}
      {reproduction ? <Icon label={REPRODUCTION_LABELS[reproduction]} {...REPRODUCTION_ICONS[reproduction]} /> : null}
    </span>
  );
}
