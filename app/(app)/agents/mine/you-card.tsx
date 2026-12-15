import Link from "next/link";
import { Avatar } from "@/components/avatar";
import { MEMBERSHIP_ROLE_LABELS } from "@/lib/organisations";
import type { PersonSummary } from "@/lib/person-summary";

/** Your summary, in full on /agents/you. */
export const YOU_HREF = "/agents/you";

/**
 * You, on your own at the top of My agents, in green: your picture, your name and role, and your record at a glance.
 * A click anywhere on it opens your summary.
 */
export function YouCard({ you, organisationName }: { you: PersonSummary; organisationName: string | null }) {
  return (
    <section
      aria-label="You"
      className="group relative flex cursor-pointer flex-col gap-4 rounded-panel border border-emerald-200 bg-emerald-50 p-5 transition hover:border-emerald-400 sm:flex-row sm:items-center sm:gap-6"
    >
      <div className="flex min-w-0 flex-1 items-center gap-4">
        <Avatar name={you.name} image={you.image} size="lg" className="!h-14 !w-14 shrink-0 text-lg" />
        <div className="min-w-0">
          <Link
            href={YOU_HREF}
            className="text-xl font-extrabold tracking-tight text-emerald-950 after:absolute after:inset-0 after:rounded-panel after:content-[''] hover:underline focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-electric-blue"
          >
            You
          </Link>
          <p className="m-0 break-words text-sm text-emerald-900">
            {you.name}
            {you.organisationRole && organisationName ? ` · ${MEMBERSHIP_ROLE_LABELS[you.organisationRole]} in ${organisationName}` : ""}
          </p>
        </div>
      </div>
      <dl className="grid grid-cols-4 gap-2 sm:w-[26rem]">
        {[
          { label: "Reported", value: you.reported },
          { label: "Resolved", value: you.resolved },
          { label: "Assigned", value: you.assigned },
          { label: "Delivered", value: you.delivered },
        ].map((stat) => (
          <div key={stat.label} className="flex flex-col-reverse rounded-xl bg-white/70 px-1 py-2 text-center">
            <dt className="text-[11px] font-semibold text-emerald-900">{stat.label}</dt>
            <dd className="text-lg font-extrabold tabular-nums text-emerald-950">{stat.value.toLocaleString()}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
