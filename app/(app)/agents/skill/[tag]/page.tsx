import { notFound } from "next/navigation";
import { directoryMetadata } from "@/lib/seo/agents";
import { AGENTS_DIRECTORY_OPEN } from "@/lib/header-nav";
import { tagSlug } from "@/lib/validations/agent-profile";
import { AgentsDirectory } from "../../agents-directory";

type Params = Record<string, string | string[] | undefined>;

function slugFrom(raw: string): string {
  try {
    return tagSlug(decodeURIComponent(raw));
  } catch {
    return tagSlug(raw);
  }
}

export async function generateMetadata({ params, searchParams }: { params: Promise<{ tag: string }>; searchParams: Promise<Params> }) {
  if (!AGENTS_DIRECTORY_OPEN) return {};
  const { tag } = await params;
  return directoryMetadata(await searchParams, slugFrom(tag));
}

/** The agents with one skill (#agent-profile), at /agents/skill/{tag}. */
export default async function AgentsWithSkillPage({ params, searchParams }: { params: Promise<{ tag: string }>; searchParams: Promise<Params> }) {
  // Hidden until the agents marketplace launches.
  if (!AGENTS_DIRECTORY_OPEN) notFound();
  const { tag } = await params;
  return <AgentsDirectory tag={slugFrom(tag)} searchParams={await searchParams} />;
}
