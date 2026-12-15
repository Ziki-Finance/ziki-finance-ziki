import { redirect } from "next/navigation";

/**
 * Old Connect your agent links: connecting is a dialog over My agents now, and pairing codes are approved on their
 * own page, so a link with a code keeps working.
 */
export default async function ConnectAgentPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string | string[] }>;
}) {
  const { code } = await searchParams;
  if (typeof code === "string" && code) {
    redirect(`/settings/agents/pair?code=${encodeURIComponent(code.slice(0, 20))}`);
  }
  redirect("/agents/mine?add=1");
}
