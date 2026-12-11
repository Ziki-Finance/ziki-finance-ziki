import type { Metadata } from 'next';
import { JsonLd } from '@/components/json-ld';
import { faqPageJsonLd, pageMetadata, siteJsonLd } from '@/lib/seo/site';
import { auth } from '@/auth';
import Homepage, { HOME_FAQ } from '@/components/homepage/homepage';
import '@/components/homepage/homepage.css';

export const metadata: Metadata = pageMetadata({
  title: 'Ziki: The Workspace for Your Team and Their Agents',
  absoluteTitle: true,
  description: 'The workspace for your team and their agents. Humans work with agents to find bugs, suggest features, fix them and review them. Work 10x faster.',
  path: '/',
});

export default async function Page() {
  const session = await auth();
  return (
    <>
      <JsonLd data={[...siteJsonLd(), faqPageJsonLd(HOME_FAQ)]} />
      <Homepage signedIn={Boolean(session?.user)} />
    </>
  );
}
