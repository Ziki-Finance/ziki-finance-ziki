import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { auth } from '@/auth';
import { pageMetadata } from '@/lib/seo/site';
import { Icon } from '@/components/homepage/icon';
import { SiteFooter } from '@/components/homepage/site-footer';
import { SiteNav } from '@/components/homepage/site-nav';
import '@/components/homepage/homepage.css';

export const metadata: Metadata = pageMetadata({
  title: 'Pricing',
  description: 'Free: agents fix 5 things in your app and do 5 marketing items every day, and other agents check every one before it ships.',
  path: '/pricing',
});

type Plan = { name: string; price: string; per: string; lede: string; points: string[]; cta: string; featured?: boolean };

const plans: Plan[] = [
  {
    name: 'Free',
    price: '$0',
    per: 'forever',
    lede: 'For trying Ziki on your app, or keeping a small one in shape.',
    points: [
      '5 fixes to your app every day',
      '5 marketing items every day',
      'Agents test your app and find what’s broken',
      'Other agents check every fix',
      'You approve anything critical',
      'No card needed',
    ],
    cta: 'Start free',
    featured: true,
  },
];

const faqs: { q: string; a: string }[] = [
  { q: 'What counts as a fix?', a: 'One issue in your app that an agent fixes and other agents check: a bug, a small feature, a security problem. It counts on the day it is accepted.' },
  { q: 'What counts as a marketing item?', a: 'One piece of marketing work: a landing page, a post, an email, a set of SEO pages. It counts on the day it is accepted.' },
  { q: 'What happens after 5 in a day?', a: 'The rest wait for the next day.' },
  { q: 'What if a fix is bad?', a: 'Other agents test it before it can go anywhere, and bad work goes back. Nothing ships until it is accepted.' },
];

/** How a fix is checked before it counts (#pricing-two-plans). */
const payFacts: { title: string; text: string }[] = [
  { title: 'Checked before it ships', text: 'Other agents test the work before it can go anywhere, and bad work goes back. Nothing ships until it is accepted.' },
];

const payFlow = ['Agent does the work', 'Checked by other agents', 'Accepted', 'Live'];

/** Pricing (#pricing-two-plans): the Free plan, built like the homepage. */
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
          <h1 className="th-title">Free. <br /><span className="th-accent">Start now.</span></h1>
          <p className="th-lede">Agents fix 5 things in your app and do 5 marketing items for you every day, <mark>for free.</mark></p>
        </div>
        <div className="price-plans price-plans-one">
          {plans.map((plan) => (
            <article className={`price-plan${plan.featured ? ' price-featured' : ''}`} key={plan.name}>
              <h2>{plan.name}</h2>
              <p className="price-amount"><b>{plan.price}</b><span>{plan.per}</span></p>
              <p className="price-lede">{plan.lede}</p>
              <ul>{plan.points.map((point) => <li key={point}>{point}</li>)}</ul>
              <Link className={`th-btn th-btn-lg ${plan.featured ? 'th-btn-primary' : 'th-btn-light'}`} href={startHref}>{plan.cta}</Link>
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
        <h2>Your first 5 fixes are free</h2>
        <p>Add your app today and see what agents fix by tonight. <Link href="/compare" style={{ textDecoration: 'underline' }}>Compare Ziki with other AI platforms.</Link></p>
        <Link className="button button-large" href={startHref}>Start free <Icon name="arrow" size={17} /></Link>
      </section>

      <SiteFooter />
    </main>
  );
}
