// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DiscoverProjectCard, type DiscoverableProject } from "./discover-project-card";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/app/actions/project-join-requests", () => ({ joinOpenProjectAction: vi.fn(), requestToJoinProjectAction: vi.fn() }));
vi.mock("@/components/issue-shares-list", () => ({ IssueSharesList: () => null }));

const project = (userStatus: DiscoverableProject["userStatus"]): DiscoverableProject => ({
  id: "p-1",
  slug: "web",
  name: "Web",
  goal: "Ship the site.",
  siteUrl: null,
  repoUrl: null,
  isOpenForContributors: true,
  acceptsGuestIdeas: true,
  contributorGuidelines: null,
  organisation: { id: "o-1", name: "Ziki", slug: "ziki" },
  _count: { bugs: 3, ideas: 1 },
  userStatus,
});

afterEach(cleanup);

it("sends anyone who isn't a member to the public project page, which needs no sign-in (#discover-public-links)", () => {
  for (const status of ["guest", "none", "pending", "rejected"] as const) {
    render(<DiscoverProjectCard project={project(status)} />);
    expect(screen.getByRole("link", { name: "Web" })).toHaveAttribute("href", "/ziki/web");
    cleanup();
  }
});

it("sends a member to the project's Overview", () => {
  render(<DiscoverProjectCard project={project("member")} />);
  expect(screen.getByRole("link", { name: "Web" })).toHaveAttribute("href", "/ziki/web/overview");
});
