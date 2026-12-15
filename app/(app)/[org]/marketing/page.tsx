import type { Metadata } from "next";
import { MarketingHome } from "./marketing-home";

export const metadata: Metadata = { title: "Marketing" };

type Props = {
  params: Promise<{ org: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** `/<org>/marketing`: where Marketing opens, its tasks. */
export default async function OrgMarketingPage({ params, searchParams }: Props) {
  const { org } = await params;
  // Called, not rendered, so its access check refuses the page itself.
  return MarketingHome({ org, query: await searchParams, assetsView: false });
}
