"use client";

import { useRouter } from "next/navigation";
import { Select } from "@/components/ui/select";

/**
 * The lists' project filter (#project-filter): All projects (the default, at `/<org>/…`: every ticket,
 * whatever its project) or one project (at `/<org>/<project>/…`). Each choice is the same list's address
 * there, with its other filters kept and back at its first page. Without `allHref` (Settings, which belong to one
 * project) there is no All projects choice.
 */
export function ProjectFilter({
  allHref,
  projects,
  current,
}: {
  allHref?: string;
  projects: Array<{ slug: string; name: string; href: string }>;
  current: string | null;
}) {
  const router = useRouter();

  function choose(slug: string) {
    const href = projects.find((project) => project.slug === slug)?.href ?? allHref;
    if (href) router.push(href);
  }

  return (
    <div className="relative inline-flex h-8 items-center">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="pointer-events-none absolute left-2.5 z-10 text-zk-muted">
        <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      </svg>
      <Select
        aria-label="Project"
        value={current ?? ""}
        onChange={choose}
        options={[
          ...(allHref ? [{ value: "", label: "All projects" }] : []),
          ...projects.map((project) => ({ value: project.slug, label: project.name })),
        ]}
        triggerClassName={`h-8 rounded-lg pl-8 text-[13px] font-medium ${
          current ? "border-electric-blue-strong/50 text-zk-text" : "text-zk-text2"
        }`}
      />
    </div>
  );
}
