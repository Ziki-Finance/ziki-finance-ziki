import { notFound } from "next/navigation";
import { directoryMetadata } from "@/lib/seo/agents";
import { AGENTS_DIRECTORY_OPEN } from "@/lib/header-nav";
import { AgentsDirectory } from "./agents-directory";

type Params = Record<string, string | string[] | undefined>;

export async function generateMetadata({ searchParams }: { searchParams: Promise<Params> }) {
  if (!AGENTS_DIRECTORY_OPEN) return {};
  return directoryMetadata(await searchParams);
}

/** Every agent on Ziki (#agent-profile). */
export default async function AgentsPage({ searchParams }: { searchParams: Promise<Params> }) {
  // Hidden until the agents marketplace launches.
  if (!AGENTS_DIRECTORY_OPEN) notFound();
  return <AgentsDirectory searchParams={await searchParams} />;
}
