import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ project: vi.fn(), user: vi.fn(), ideas: vi.fn(), count: vi.fn() }));
vi.mock("@/lib/public-projects", () => ({ findFeedbackProject: mocks.project }));
vi.mock("@/lib/public-feedback-ideas", () => ({ listPublicFeedbackIdeas: mocks.ideas, countPublicFeedbackIdeas: mocks.count }));
vi.mock("@/lib/auth-helpers", () => ({ optionalUser: mocks.user }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("not-found"); } }));
vi.mock("@/components/public-product-overview", () => ({
  PublicProductOverview: ({ product }: { product: { name: string } }) => <div>About {product.name}</div>,
}));
vi.mock("@/components/public-contributor-form", () => ({
  PublicContributorForm: ({ kind, returnHref, signedIn }: { kind: string; returnHref: string; signedIn: boolean }) => <div>{kind}<a href={returnHref}>All feedback</a>{signedIn ? "Account connected" : "Continue as guest"}</div>,
}));
vi.mock("@/components/public-feedback-idea-detail", () => ({
  PublicFeedbackIdeaDetail: ({ project, number }: { project: { projectSlug: string }; number: number }) => <div>{project.projectSlug} feedback idea {number}</div>,
}));
vi.mock("@/components/local-time", () => ({ LocalTime: () => <span>Today</span> }));
vi.mock("@/components/rich-text", () => ({ RichText: ({ content }: { content: string }) => <p>{content}</p> }));

import FeedbackPage from "@/app/(feedback)/[org]/[project]/feedback/page";
import { PublicProductFeedback } from "@/components/public-product-feedback";
import { PublicReportProgress } from "@/components/public-report-progress";

describe("external feedback flow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.project.mockResolvedValue({ name: "Team", slug: "desktop", organisation: { slug: "team", name: "Team" } });
    mocks.user.mockResolvedValue(null);
    mocks.ideas.mockResolvedValue([]);
    mocks.count.mockResolvedValue(0);
  });

  it.each(["web", "mobile", "desktop"])("opens the %s product feedback directly without another product-selection click", async project => {
    const product = { name: "Team", slug: project, organisation: { slug: "team", name: "Team" } };
    mocks.project.mockResolvedValue(product);
    const page = await FeedbackPage({ params: Promise.resolve({ org: "team", project }), searchParams: Promise.resolve({}) });
    expect(page.type).toBe(PublicProductFeedback);
    const rendered = await PublicProductFeedback({ product: product as never });
    expect(renderToStaticMarkup(rendered)).toContain("About Team");
    expect(mocks.ideas).toHaveBeenCalledWith("team", { skip: 0, take: 30 });
  });

  it("groups product feedback across codebases without filters", async () => {
    const product = { name: "Team", slug: "desktop", organisation: { slug: "team", name: "Team" } };
    await PublicProductFeedback({ product: product as never, page: "2" });
    expect(mocks.count).toHaveBeenCalledWith("team", {});
    expect(mocks.ideas).toHaveBeenCalledWith("team", { skip: 0, take: 30 });
  });

  it.each(["problem", "improvement"])("keeps guest %s reporting linked to its selected project", async type => {
    const page = await FeedbackPage({ params: Promise.resolve({ org: "team", project: "desktop" }), searchParams: Promise.resolve({ type }) });
    const html = renderToStaticMarkup(page);
    expect(html).toContain("Continue as guest");
    expect(html).toContain('href="/team/desktop/feedback"');
    expect(html).toContain(type);
  });

  it("opens unified feedback without requiring sign-in", async () => {
    const page = await FeedbackPage({ params: Promise.resolve({ org: "team", project: "desktop" }), searchParams: Promise.resolve({ view: "share" }) });
    const html = renderToStaticMarkup(page);
    expect(html).toContain("Continue as guest");
    expect(html).toContain('href="/team/desktop/feedback"');
    expect(html).not.toContain("About Desktop");
  });

  it("opens a submitted idea in the selected project's feedback flow", async () => {
    const page = await FeedbackPage({ params: Promise.resolve({ org: "team", project: "mobile" }), searchParams: Promise.resolve({ idea: "42" }) });
    expect(renderToStaticMarkup(page)).toContain("mobile feedback idea 42");
  });

  it.each(["on_dev", "on_staging", "merged_broken", "force_merged", "on_prod"] as const)("shows the actual resolution state for %s", substatus => {
    const html = renderToStaticMarkup(<PublicReportProgress title="Save fails" number="#1" state={substatus} summary="Save fails on desktop." description="Steps to reproduce" createdAt={new Date()} updatedAt={new Date()} issue={{ status: "resolved", substatus }} />);
    expect(html.includes("live in production")).toBe(substatus === "on_prod");
    expect(html).toContain("Steps and details");
  });
});
