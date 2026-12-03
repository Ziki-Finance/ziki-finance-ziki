import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { issuesPath, refOf, settingsPath } from "@/lib/project-paths";
import { ProjectFilter } from "@/components/project-filter";
import { CopyProjectIdButton } from "@/app/(app)/projects/copy-project-id";
import { settingsAccess } from "./settings-project";
import { SettingsTabs } from "./settings-tabs";
import { SETTINGS_TABS } from "./tabs";

/**
 * Settings' top (#project-settings): where you are and the project's name on the left; its id and the project switcher
 * on the right; then the big tabs. Settings belong to one project; the switcher opens another project's.
 */
export async function SettingsHeader({ org, slug }: { org: string; slug: string }) {
  const { organisationId, project, isOrgMember, admin } = await settingsAccess(org, slug);
  if (!isOrgMember || !organisationId) notFound();
  const projects = await prisma.project.findMany({
    where: { organisationId, archivedAt: null },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    select: { id: true, slug: true, name: true, organisation: { select: { slug: true } } },
  });
  const tabs = SETTINGS_TABS.filter((tab) => tab.access === "member" || admin).map(
    (tab) => ({ label: tab.label, href: settingsPath(project.ref, tab.id) }),
  );

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          {/* Where you are: the project's lists, then this page. */}
          <nav aria-label="Breadcrumb" className="text-[13px] text-zk-text2">
            <ol className="m-0 flex list-none flex-wrap items-center gap-1.5 p-0">
              <li>
                <Link href={issuesPath(project.ref, "your_work")} className="rounded-md px-1 py-0.5 font-bold text-zk-text hover:bg-zk-chip">
                  {project.name}
                </Link>
              </li>
              <li aria-hidden="true" className="text-zk-muted">/</li>
              <li aria-current="page" className="px-1 font-medium">Settings</li>
            </ol>
          </nav>
          <h1 className="m-0 text-[28px] font-extrabold tracking-[-0.02em] text-zk-text">
            {project.name} settings
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {admin ? (
            <div className="flex flex-wrap items-center gap-2 text-sm text-zk-muted">
              <span>Project ID</span>
              <code className="rounded bg-zk-chip px-1.5 py-0.5 font-mono text-[12px] text-zk-text2">{project.id}</code>
              <CopyProjectIdButton projectId={project.id} />
            </div>
          ) : null}
          {projects.length > 1 ? (
            <ProjectFilter
              projects={projects.map((item) => ({ slug: item.slug, name: item.name, href: settingsPath(refOf(item)) }))}
              current={project.slug}
            />
          ) : null}
        </div>
      </header>
      <SettingsTabs tabs={tabs} />
    </div>
  );
}
