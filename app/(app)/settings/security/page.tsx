import { redirect } from "next/navigation";

/** Keep old security URLs working; sign-in controls now live on the main Settings screen. */
export default async function SecuritySettingsPage({ searchParams }: {
  searchParams: Promise<{ google?: string; googleSecurity?: string }>;
}) {
  const params = await searchParams;
  const query = new URLSearchParams({ section: "security" });
  if (params.google) query.set("google", params.google);
  if (params.googleSecurity) query.set("googleSecurity", params.googleSecurity);
  redirect(`/settings?${query.toString()}`);
}
