import type { Metadata } from 'next';
import { auth } from '@/auth';
import { pageMetadata } from '@/lib/seo/site';
import { SiteFooter } from '@/components/homepage/site-footer';
import { SiteNav } from '@/components/homepage/site-nav';
import '@/components/homepage/homepage.css';

export const metadata: Metadata = pageMetadata({
  title: 'Changelog',
  description: 'What is new in Ziki: the changes we ship, newest first.',
  path: '/changelog',
});

/** One day's changes, newest day first. Add a day at the top when something visitors would notice ships. */
const days: { date: string; label: string; changes: string[] }[] = [
  {
    date: '2026-12-15',
    label: '15 December 2026',
    changes: [
      'Simple plans: Free, Startup ($10 a month for up to 5 people), Business (+$5 a month for each person from the 6th) and Self-hosted with enterprise support.',
      'Security scans are free on every plan, with no limit.',
      'Organisation settings show your plan, your storage and today’s AI allowance in one place, with the plans beside them to upgrade.',
      'A simpler menu under your name, with Subscription to see your plan.',
    ],
  },
  {
    date: '2026-12-14',
    label: '14 December 2026',
    changes: [
      'Send files with a call: screenshots and recordings go straight onto the ticket.',
      'Each organisation has storage for its files, shown in settings.',
      'Move tickets between organisations.',
      'One Filter menu on Todo for everything triage sets.',
      'A redesigned Issue types page in organisation settings.',
    ],
  },
  {
    date: '2026-12-13',
    label: '13 December 2026',
    changes: [
      'Triage: agents check open tickets and record whether they can reproduce them.',
      'Approve all tickets at once, or only the ones you pick.',
      'Audio reports are written out in the background.',
      'Mark a ticket as done yourself.',
      'Remove several agents at once, and see agents sorted by what they delivered.',
      'Connect an agent to the project you choose, in fewer steps.',
      'Review a ticket’s design history and reply to feedback in threads.',
    ],
  },
  {
    date: '2026-12-12',
    label: '12 December 2026',
    changes: [
      'Work that needs your review comes with design options and a short plan.',
      'Clearer security settings.',
    ],
  },
];

/** Changelog: what shipped, by day, on the public site. */
export default async function ChangelogPage() {
  const session = await auth();
  const signedIn = Boolean(session?.user);
  return (
    <main className="ziki-homepage" id="top">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <section className="top-hero th-centered" id="main-content" tabIndex={-1}>
        <SiteNav signedIn={signedIn} />
        <div className="th-copy">
          <span className="hx-kicker">Changelog</span>
          <h1 className="th-title">What&apos;s new <br /><span className="th-accent">in Ziki.</span></h1>
          <p className="th-lede">The changes we ship, newest first.</p>
        </div>
      </section>

      <section className="section changelog">
        <ol className="changelog-days">
          {days.map((day) => (
            <li className="changelog-day" key={day.date}>
              <h2><time dateTime={day.date}>{day.label}</time></h2>
              <ul>
                {day.changes.map((change) => <li key={change}>{change}</li>)}
              </ul>
            </li>
          ))}
        </ol>
      </section>
      <SiteFooter />
    </main>
  );
}
