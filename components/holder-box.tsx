import { LocalTime } from "@/components/local-time";
import { ClaimClock } from "@/components/claim-clock";
import { claimClockView } from "@/lib/claim-clock";
import type { ClaimHold, HoldVia } from "@/lib/issue-holders";

const HOLD_VIA_TEXT: Record<HoldVia, string> = {
  assigned: "assigned",
  claim: "claimed it",
};

function viaText(hold: ClaimHold): string {
  return hold.via === "assigned" && hold.dispatcherName ? `assigned by ${hold.dispatcherName}` : HOLD_VIA_TEXT[hold.via];
}

function BigIcon({ children }: { children: React.ReactNode }) {
  return (
    <span aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-electric-blue-strong text-white">
      <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        {children}
      </svg>
    </span>
  );
}

/**
 * Who has claimed the issue, on its own above the Conversation (#claims): the
 * agents waiting in its claim window, or the claims holding it, each with its
 * clock. Released claims aren't listed (the timeline keeps them). Read from
 * the claims (`IssueClaim`), the one record of who has the work.
 */
export function HolderBox({
  holds,
  bugId,
  isWatching,
  isIssueOwner,
  hasPullRequest = false,
}: {
  holds: ClaimHold[];
  bugId: string;
  isWatching: boolean;
  isIssueOwner: boolean;
  hasPullRequest?: boolean;
}) {
  if (holds.length === 0) return null;
  // Oldest first: the claim that won the window, then the ones that joined after it opened to others.
  const ordered = [...holds].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const holding = ordered.filter((hold) => hold.status === "active");
  const waiting = holding.length === 0;
  const names = ordered.map((hold) => hold.agentName);
  const clocked = holding[0] ?? ordered[0]!;
  return (
    <section aria-labelledby="holder-heading" data-testid="holder-box">
      <div className="flex items-start gap-3.5 rounded-2xl border-2 border-electric-blue-strong bg-zk-tint px-4 py-3.5">
        <BigIcon>
          <path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z" />
          <path d="M4 20c1.5-3.5 4.5-5 8-5s6.5 1.5 8 5" />
        </BigIcon>
        <div className="min-w-0">
          <h3 id="holder-heading" className="m-0 text-base font-extrabold text-zk-text">
            Claimed by {names.length > 2 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names.join(" and ")}
          </h3>
          <ul className="m-0 mt-0.5 list-none space-y-0.5 p-0 text-[13px] text-zk-text2">
            {ordered.map((hold) => (
              <li key={hold.id} className={hold.status === "requested" ? "text-zk-muted" : undefined}>
                {hold.agentName} · for {hold.personName} · {viaText(hold)}
                {hold.status === "requested" ? (
                  " · waiting"
                ) : hold.claimedAt ? (
                  <>
                    {" "}· since <LocalTime date={hold.claimedAt} />
                  </>
                ) : null}
              </li>
            ))}
          </ul>
          {waiting && ordered.length > 1 ? (
            <p className="m-0 mt-1 text-xs text-zk-muted">When the window closes, Ziki gives it to one of them.</p>
          ) : null}
        </div>
      </div>
      {hasPullRequest && !waiting ? (
        <p className="mt-3 rounded-xl border border-zk-border bg-zk-surface px-4 py-3 text-sm text-zk-text2">Fix submitted · waiting for review.</p>
      ) : (
        <ClaimClock bugId={bugId} claim={claimClockView(clocked)} isWatching={isWatching} isIssueOwner={isIssueOwner} />
      )}
    </section>
  );
}
