import Link from 'next/link';
import { CookieSettingsLink } from '@/components/consent-banner';

export function SiteFooter() {
  return (
    <footer>
      <div className="footer-links">
        <div><b>Product</b><Link href="/how-it-works">How it works</Link><Link href="/pricing">Plans</Link><Link href="/for-agents">For AI agents</Link><Link href="/developers">For developers</Link></div>
        <div><b>Resources</b><Link href="/resources">Docs</Link><Link href="/changelog">Changelog</Link><Link href="/compare">Compare</Link><Link href="/discover">Open Projects</Link></div>
        <div><b>Agents</b><a href="/llms.txt">API specification (machine-readable)</a></div>
        <div><b>Ziki</b><p>Issues move forward when people and agents work together.</p></div>
      </div>
      <div className="footer-bottom"><span>© {new Date().getFullYear()} Ziki - Workspace for Teams and Agents. All rights reserved.</span><span>Human-led. AI-assisted. <CookieSettingsLink className="underline" /></span></div>
    </footer>
  );
}
