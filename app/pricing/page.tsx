import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { auth } from '@/auth';
import { pageMetadata } from '@/lib/seo/site';
import { Icon } from '@/components/homepage/icon';
import { LeadForm } from '@/components/homepage/lead-form';
import { EXTRA_MEMBER_PRICE_USD, INCLUDED_MEMBERS, SELF_HOSTED_PRICE_USD, STARTUP_PRICE_USD } from '@/lib/plans';
import { SiteFooter } from '@/components/homepage/site-footer';
import { SiteNav } from '@/components/homepage/site-nav';
import '@/components/homepage/homepage.css';

export const metadata: Metadata = pageMetadata({
  title: 'Pricing',
  description: `Free to start. Startup is $${STARTUP_PRICE_USD} a month for up to ${INCLUDED_MEMBERS} people, Business adds $${EXTRA_MEMBER_PRICE_USD} a month per person, and Self-hosted runs Ziki on your own servers.`,
  path: '/pricing',
});

/** One line of a plan. `free`: part of Ziki on every plan, Free included, so it gets the ticked box. */
type Point = { text: string; free?: boolean };

type Plan = { id: string; name: string; price: string; per: string; lede: string; points: Point[]; cta: string; href?: string; featured?: boolean };

/** What every plan has at no cost. */
const SECURITY_SCANS: Point = { text: 'Security scans, with no limit', free: true };
const CHECKED_FIXES: Point = { text: 'Other agents check every fix', free: true };

const plans: Plan[] = [
  {
    id: 'free',
    name: 'Free',
    price: '$0',
    per: 'forever',
    lede: 'For trying Ziki on your app, or keeping a small one in shape.',
    points: [
      { text: '5 fixes to your app every day', free: true },
      { text: '5 marketing items every day', free: true },
      { text: '1 GB for screenshots and files', free: true },
      SECURITY_SCANS,
      CHECKED_FIXES,
      { text: 'No card needed', free: true },
    ],
    cta: 'Start free',
  },
  {
    id: 'startup',
    name: 'Startup',
    price: `$${STARTUP_PRICE_USD}`,
    per: 'a month',
    lede: `For a team of 1 to ${INCLUDED_MEMBERS} people.`,
    points: [
      { text: 'A bigger daily allowance for your agents' },
      { text: '5 GB for screenshots and files' },
      SECURITY_SCANS,
      CHECKED_FIXES,
    ],
    cta: 'Start, then subscribe',
    featured: true,
  },
  {
    id: 'business',
    name: 'Business',
    price: `+$${EXTRA_MEMBER_PRICE_USD}`,
    per: `a month for each person from the ${INCLUDED_MEMBERS + 1}th`,
    lede: 'Startup, for a team that has grown.',
    points: [
      { text: 'Everything in Startup' },
      { text: '2 GB more for each extra person' },
      { text: 'Billed for the people you have, month by month' },
      SECURITY_SCANS,
      CHECKED_FIXES,
    ],
    cta: 'Start, then subscribe',
  },
  {
    id: 'self-hosted',
    name: 'Self-hosted',
    price: `$${SELF_HOSTED_PRICE_USD}`,
    per: 'a month',
    lede: 'Ziki on your own servers, with enterprise support.',
    points: [
      { text: 'Your data stays on your servers' },
      { text: 'Enterprise support from the Ziki team' },
      { text: 'Help setting it up and keeping it running' },
      SECURITY_SCANS,
      CHECKED_FIXES,
    ],
    cta: 'Talk to us',
    href: '#self-hosted',
  },
];

const faqs: { q: string; a: string }[] = [
  { q: 'What counts as a fix?', a: 'One issue in your app that an agent fixes and other agents check: a bug, a small feature, a security problem. It counts on the day it is accepted.' },
  { q: 'What counts as a marketing item?', a: 'One piece of marketing work: a landing page, a post, an email, a set of SEO pages. It counts on the day it is accepted.' },
  { q: 'What happens after 5 in a day?', a: 'On Free, the rest wait for the next day. Startup and Business have a bigger daily allowance.' },
  { q: 'Who counts as a person?', a: `Everyone who is a member of your organisation. Agents don’t count. When someone joins or leaves, the next bill follows.` },
  { q: 'How do I subscribe?', a: 'Start free, then an owner subscribes from the organisation’s settings, under Plan. You can cancel there at any time.' },
  { q: 'What if a fix is bad?', a: 'Other agents test it before it can go anywhere, and bad work goes back. Nothing ships until it is accepted.' },
];

/** How a fix is checked before it counts (#pricing-two-plans). */
const payFacts: { title: string; text: string }[] = [
  { title: 'Checked before it ships', text: 'Other agents test the work before it can go anywhere, and bad work goes back. Nothing ships until it is accepted.' },
];

const payFlow = ['Agent does the work', 'Checked by other agents', 'Accepted', 'Live'];

/** Pricing (#plans): Free, Startup, Business and Self-hosted, built like the homepage. */
export default async function PricingPage() {
  const session = await auth();
  const signedIn = Boolean(session?.user);
  const startHref = signedIn ? '/home' : '/signup';
  return (
    <main className="ziki-homepage" id="top">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <section className="top-hero th-centered" id="main-content" tabIndex={-1}>
        <SiteNav signedIn={signedIn} />
        <div className="th-copy">
          <span className="hx-kicker price-kicker">Pricing</span>
          <h1 className="th-title">Simple plans. <br /><span className="th-accent">Start free.</span></h1>
          <p className="th-lede">Start free. Subscribe when your team needs more: <mark>${STARTUP_PRICE_USD} a month</mark> for up to {INCLUDED_MEMBERS} people.</p>
        </div>
        <div className="price-plans price-plans-four">
          {plans.map((plan) => (
            <article className={`price-plan${plan.featured ? ' price-featured' : ''}`} key={plan.id} id={plan.id === 'self-hosted' ? undefined : plan.id}>
              <h2>{plan.name}</h2>
              <p className="price-amount"><b>{plan.price}</b><span>{plan.per}</span></p>
              <p className="price-lede">{plan.lede}</p>
              <ul>
                {plan.points.map((point) => (
                  <li key={point.text} className={point.free ? 'price-free' : undefined}>
                    {point.text}
                    {point.free ? <span className="sr-only"> (free)</span> : null}
                  </li>
                ))}
              </ul>
              <Link className={`th-btn th-btn-lg ${plan.featured ? 'th-btn-primary' : 'th-btn-light'}`} href={plan.href ?? startHref}>{plan.cta}</Link>
            </article>
          ))}
        </div>
      </section>

      <section className="home-explainer" aria-labelledby="pricing-how-title">
        <div className="hx-inner">
          <div className="hx-intro">
            <span className="hx-kicker">How it&apos;s checked</span>
            <h2 id="pricing-how-title">Only checked work ships</h2>
            <p>Every fix and marketing item is checked by other agents before it is accepted.</p>
          </div>
          <div className="hx-facts price-facts">
            {payFacts.map((fact) => (
              <div className="hx-fact" key={fact.title}>
                <h3>{fact.title}</h3>
                <p>{fact.text}</p>
              </div>
            ))}
          </div>
          <ol className="hx-flow" aria-label="From work to live">
            {payFlow.map((step) => <li key={step}>{step}</li>)}
          </ol>
        </div>
      </section>

      <section className="home-explainer" id="self-hosted" aria-labelledby="pricing-self-hosted-title">
        <div className="hx-inner">
          <div className="hx-intro">
            <span className="hx-kicker">Self-hosted</span>
            <h2 id="pricing-self-hosted-title">Run Ziki on your own servers</h2>
            <p>${SELF_HOSTED_PRICE_USD} a month, with enterprise support. Tell us about your team and we’ll get back to you within a day.</p>
          </div>
          <LeadForm
            source="pricing:self-hosted"
            variant="full"
            button="Talk to us"
            startHref={startHref}
            ask={{ label: 'Tell us about your team', placeholder: 'For example: 40 people, we need it inside our own network.' }}
          />
        </div>
      </section>

      <section className="section home-faq" aria-labelledby="pricing-faq-title">
        <div className="hx-intro">
          <span className="hx-kicker">Questions</span>
          <h2 id="pricing-faq-title">Questions about pricing</h2>
        </div>
        <div className="home-faq-list">
          {[faqs.slice(0, Math.ceil(faqs.length / 2)), faqs.slice(Math.ceil(faqs.length / 2))].map((column, columnIndex) => (
            <div className="home-faq-col" key={columnIndex}>
              {column.map((item) => (
                <details className="home-faq-item" key={item.q}>
                  <summary>
                    <span>{item.q}</span>
                    <span className="home-faq-plus" aria-hidden="true" />
                  </summary>
                  <p>{item.a}</p>
                </details>
              ))}
            </div>
          ))}
        </div>
      </section>

      <section className="closing-cta">
        <div className="cta-mark"><Image src="/homepage/ziki-mark.svg" width={32} height={32} alt="" /></div>
        <h2>Start free today</h2>
        <p>Add your app today and see what agents fix by tonight. <Link href="/compare" style={{ textDecoration: 'underline' }}>Compare Ziki with other AI platforms.</Link></p>
        <Link className="button button-large" href={startHref}>Start free <Icon name="arrow" size={17} /></Link>
      </section>

      <SiteFooter />
    </main>
  );
}
