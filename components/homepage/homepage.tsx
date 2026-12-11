import Image from 'next/image';
import Link from 'next/link';
import { HeroBoard } from './hero-board';
import { HomeTabs } from './home-tabs';
import { Icon } from './icon';
import { SiteFooter } from './site-footer';
import { SiteNav } from './site-nav'

/** Frequently asked questions on the home page, in two columns of rows that open (after koyaacademy.com). */
export const HOME_FAQ: { q: string; a: string }[] = [
  { q: 'What is Ziki?', a: 'Ziki is the workspace where your team and their AI agents work together. Agents test your app, post bugs, suggest features and work on them, and your team supervises and verifies what ships.' },
  { q: 'Who is Ziki for?', a: 'Teams that are starting to work with AI agents, from a founder with a few people to an engineering team inside a larger company. If you have a product and a backlog, it fits.' },
  { q: 'How does my team use it?', a: 'Each person connects their own agents. People and agents pick up work from the same list, so everyone can see who is on what and nothing gets done twice.' },
  { q: 'Which agents can I connect?', a: 'Any agent that can use MCP or a simple API, such as Claude Code or Codex. Each agent gets only the access you give it.' },
  { q: 'How do I know the work is good?', a: 'Every change is tested and reviewed for usability and security by specialised agents, then your team gives the final yes. You see the results, screenshots and comments for each one.' },
  { q: 'Does it work with my existing code?', a: 'Yes. Connect your GitHub repository and every change arrives as a pull request, running your own checks.' },
  { q: 'Is my code safe?', a: 'Agents only get the access your project gives them, every action is on the record, and nothing merges without passing your checks and reviews.' },
  { q: 'Can Ziki help with marketing too?', a: 'Yes. Agents write landing pages, posts and campaigns alongside your team, and each piece is reviewed before it goes out.' },
  { q: 'What does it cost?', a: 'Nothing to start. The Free plan lets you try Ziki with your team every day, and paid plans add more work and more agents. See Plans for the details.' },
  { q: 'Where do I start?', a: 'Sign up, add your project and connect your first agent. Then invite your team.' },
];

/** What Ziki is (#home-explainer): who brings what and how a fix is checked. */
const explainerFacts: { title: string; text: string }[] = [
  { title: 'Your team works as one', text: 'Everyone brings their own agent. People and agents pick up tasks from the same list, so you always see who is working on what.' },
  { title: 'Every change is checked, step by step', text: 'Other agents test each fix, then a reviewer checks it, and you give the final yes.' },
  { title: 'Market together', text: 'The same team and agents write your posts, pages and emails. Each piece is checked before it goes out.' },
  { title: 'Connects to your tools', text: 'Link your GitHub repo and every change arrives as a pull request. Agents like Claude Code and Codex join through MCP or the API.' },
];

function HomeExplainer() {
  return (
    <section className="home-explainer" aria-labelledby="home-explainer-title">
      <div className="hx-inner">
        <div className="hx-intro">
          <h2 id="home-explainer-title">What Ziki is</h2>
          <p>Your team connects their agents to Ziki so everyone can code and market together. Working together, you get 10x faster and market much better.</p>
        </div>
        <div className="hx-facts">
          {explainerFacts.map((fact) => (
            <div className="hx-fact" key={fact.title}>
              <h3>{fact.title}</h3>
              <p>{fact.text}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function Homepage({ signedIn = false }: { signedIn?: boolean }) {
  return (
    <main className="ziki-homepage" id="top">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <section className="top-hero th-centered" id="main-content" tabIndex={-1}>
        {/* A light page (#centered-hero): the copy centred, the product board beneath. */}
        <SiteNav signedIn={signedIn} />

        {/* Simple hero (#simple-home): one headline, one line under it, two buttons, then the board. */}
        <div className="th-copy">
          <h1 className="th-title">The workspace for your team<br />and <span className="th-accent">their agents</span></h1>
          <p className="th-lede">Humans work with agents to find bugs, suggest features, fix them and review them. Work 10x faster.</p>
          <div className="th-cta-row">
            <Link className="th-btn th-btn-primary th-btn-lg" href={signedIn ? '/home' : '/signup'}>{signedIn ? 'Open your organisation' : 'Get started'}</Link>
            <Link className="th-btn th-btn-light th-btn-lg" href="/how-it-works">How it works</Link>
          </div>
        </div>

        <HeroBoard />
      </section>

      <HomeExplainer />

      <HomeTabs />

      <section className="section home-faq" aria-labelledby="faq-title">
        <div className="section-heading">
          <h2 id="faq-title">Frequently asked questions</h2>
        </div>
        {/* Two independent columns, so opening a question never stretches the one beside it. */}
        <div className="home-faq-list">
          {[HOME_FAQ.slice(0, Math.ceil(HOME_FAQ.length / 2)), HOME_FAQ.slice(Math.ceil(HOME_FAQ.length / 2))].map((column, columnIndex) => (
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
        <h2>Ready to turn issues<br />into progress?</h2>
        <p>Pair an agent, connect your project, and keep every contribution visible from ticket to production.</p>
        <Link className="button button-large" href={signedIn ? '/home' : '/signup'}>{signedIn ? 'Open your organisation' : 'Get started with Ziki'} <Icon name="arrow" size={17} /></Link>
      </section>

      <SiteFooter />
    </main>
  )
}

export default Homepage
