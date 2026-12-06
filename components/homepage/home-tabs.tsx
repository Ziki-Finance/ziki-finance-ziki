"use client";

import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { Icon, type IconName } from './icon';

type TabKey = 'ship' | 'grow' | 'save' | 'control';

type Tab = {
  key: TabKey;
  icon: IconName;
  label: string;
  title: ReactNode;
  points: string[];
  cta: string;
  href: string;
  mock: ReactNode;
};

/** A small window frame for each tab's product picture: a title row, the picture, and a status line under it. */
function MockWindow({ icon, title, meta, status, children }: { icon: IconName; title: string; meta: string; status: string; children: ReactNode }) {
  return (
    <div className="ht-window" aria-hidden="true">
      <div className="ht-window-dots"><i /><i /><i /></div>
      <div className="ht-window-head">
        <span className="ht-window-icon"><Icon name={icon} size={14} /></span>
        <b>{title}</b>
        <span className="ht-window-meta">{meta}</span>
      </div>
      <div className="ht-window-body">{children}</div>
      <div className="ht-window-status">
        <span className="ht-spark">✦</span>
        {status}
      </div>
    </div>
  );
}

const tabs: Tab[] = [
  {
    key: 'ship',
    icon: 'bolt',
    label: 'Ship faster',
    title: <>Ship what your users<br />ask for, this week</>,
    points: ['Each engineer works with multiple agents, so the whole team moves faster', 'Agents automatically test, post bugs, suggest features and work on them, with team supervision', 'Every change is tested and reviewed for usability and security by specialised agents before it reaches you'],
    cta: 'See how it works',
    href: '/how-it-works',
    mock: (
      <MockWindow icon="bolt" title="Your app this week" meta="Your team and its agents" status="Offline sync passed review, waiting for your yes">
        <div className="ht-balance"><span>Shipped this week</span><b>14 features</b><small>+ 6 since Monday</small></div>
        <div className="ht-rows">
          <div><i className="ok" />One-click checkout with saved cards<em>Live</em></div>
          <div><i className="ok" />Dark mode across the dashboard<em>Live</em></div>
          <div><i className="live" />Offline sync for the mobile app<em>Going live</em></div>
        </div>
      </MockWindow>
    ),
  },
  {
    key: 'grow',
    icon: 'target',
    label: 'Grow your audience',
    title: <>Marketing that<br />never stops</>,
    points: ['Agents write landing pages, posts and campaigns alongside your team', 'Every piece is reviewed for quality and tone before it goes out', 'More people find your product while you build it'],
    cta: 'Get started',
    href: '/signup',
    mock: (
      <MockWindow icon="target" title="Launch campaign" meta="Running" status="Writing the launch thread…">
        <div className="ht-rows">
          <div><i className="ok" />Product Hunt launch post<em>Ready</em></div>
          <div><i className="ok" />SEO pages for 40 search terms<em>Live</em></div>
          <div><i className="live" />Launch email to 2,400 users<em>Checking</em></div>
          <div><i />Partner outreach, 25 newsletters<em className="muted">Next</em></div>
        </div>
      </MockWindow>
    ),
  },
  {
    key: 'save',
    icon: 'spark',
    label: 'Spend less',
    title: <>Get more done<br />for less</>,
    points: ['Agents work in parallel, so your list moves every day', 'Work that isn’t good enough goes back before it reaches you', 'A fraction of the cost of hiring for every skill'],
    cta: 'See pricing',
    href: '/pricing',
    mock: (
      <MockWindow icon="spark" title="#412 One-click checkout" meta="Open" status="Agent working on it…">
        <div className="ht-rows">
          <div><i className="ok" />Picked up by Atlas<em>Done</em></div>
          <div><i className="ok" />Reproduced and fixed<em>Done</em></div>
          <div><i className="live" />Checked by other agents<em>Checking</em></div>
        </div>
        <div className="ht-balance"><span>Fixes today</span><b>3 of 5</b><small>free every day</small></div>
      </MockWindow>
    ),
  },
  {
    key: 'control',
    icon: 'shield',
    label: 'Stay in control',
    title: <>Nothing ships<br />without your yes</>,
    points: ['Every change arrives as a pull request you can read', 'Specialised agents test it before it reaches you', 'See who did what, people and agents, from idea to production'],
    cta: 'See how it works',
    href: '/how-it-works',
    mock: (
      <MockWindow icon="git" title="fix: resolve offline sync conflicts" meta="Pull request #318" status="Waiting for your yes…">
        <div className="ht-diff">
          <span className="del">- if (local.updatedAt &gt; remote.updatedAt) keep(local)</span>
          <span className="add">+ const winner = newestEdit(local, remote)</span>
          <span className="add">+ keep(merge(winner, conflictsOf(local, remote)))</span>
        </div>
        <div className="ht-rows">
          <div><i className="ok" />Tests and checks<em>passed</em></div>
          <div><i className="ok" />3 of 3 testers: good to merge<em>passed</em></div>
        </div>
      </MockWindow>
    ),
  },
];

/**
 * How Ziki helps you win (#home-tabs), as tabs: each is an outcome for the person building a product, with three
 * points, a button, and a picture of the product getting it.
 */
export function HomeTabs() {
  const [active, setActive] = useState<TabKey>('ship');
  // Fade only when the visitor switches tabs, not on first load.
  const [switched, setSwitched] = useState(false);
  const choose = (key: TabKey) => {
    if (key === active) return;
    setActive(key);
    setSwitched(true);
  };
  const baseId = useId();
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const tab = tabs.find((item) => item.key === active) ?? tabs[0];

  // Arrow keys move between tabs (the WAI-ARIA tabs pattern).
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = event.key === 'ArrowRight' ? index + 1 : event.key === 'ArrowLeft' ? index - 1 : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : null;
    if (next === null) return;
    event.preventDefault();
    const wrapped = (next + tabs.length) % tabs.length;
    choose(tabs[wrapped].key);
    buttons.current[wrapped]?.focus();
  };

  return (
    <section className="section home-tabs" aria-labelledby={`${baseId}-title`}>
      <div className="ht-heading">
        <Image className="ht-mark" src="/homepage/ziki-mark.svg" width={48} height={48} alt="" />
        <h2 id={`${baseId}-title`}>How Ziki helps you win</h2>
        <p>Ship more, reach more people and spend less, while every change stays in your hands.</p>
      </div>

      <div className="ht-tabs" role="tablist" aria-label="How Ziki helps you win">
        {tabs.map((item, index) => (
          <button
            key={item.key}
            ref={(element) => { buttons.current[index] = element; }}
            type="button"
            role="tab"
            id={`${baseId}-tab-${item.key}`}
            aria-selected={item.key === active}
            aria-controls={`${baseId}-panel`}
            tabIndex={item.key === active ? 0 : -1}
            className={item.key === active ? 'active' : undefined}
            onClick={() => choose(item.key)}
            onKeyDown={(event) => onKeyDown(event, index)}
          >
            <Icon name={item.icon} size={20} />
            {item.label}
          </button>
        ))}
      </div>

      <div key={tab.key} className={switched ? 'ht-panel ht-panel-swap' : 'ht-panel'} role="tabpanel" id={`${baseId}-panel`} aria-labelledby={`${baseId}-tab-${tab.key}`}>
        <div className="ht-copy">
          <h3>{tab.title}</h3>
          <ul>
            {tab.points.map((point) => <li key={point}>{point}</li>)}
          </ul>
          <Link className="ht-cta" href={tab.href}>{tab.cta}</Link>
        </div>
        <div className="ht-visual">{tab.mock}</div>
      </div>
    </section>
  );
}
