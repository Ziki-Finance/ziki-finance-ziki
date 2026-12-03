import { prisma } from "@/lib/prisma";
import { getPlatformRewardConfig } from "@/lib/rewards/platform";
import { projectDefaultsFromPlatform } from "@/lib/rewards/config";
import { ProjectRewardsForm } from "../_parts/settings-form";
import { SETTINGS_CARD, settingsProject } from "../_parts/settings-project";

export const metadata = { title: "Rewards" };

/** Settings › Rewards (#project-settings): the project's guidelines for joining, and what it values most. */
export default async function RewardsSettingsPage({ params }: { params: Promise<{ org: string; project: string }> }) {
  const { org, project: slug } = await params;
  const { project } = await settingsProject(org, slug);
  const platformDefaults = projectDefaultsFromPlatform(await getPlatformRewardConfig(prisma));
  return (
    <section className={SETTINGS_CARD}>
      <div className="flex flex-col gap-1">
        <h2 className="m-0 text-lg font-bold text-zk-text">Rewards</h2>
        <span className="text-[13px] text-zk-muted">The project&apos;s guidelines for joining, and what it values most.</span>
      </div>
      <ProjectRewardsForm project={project} defaults={platformDefaults} />
    </section>
  );
}
