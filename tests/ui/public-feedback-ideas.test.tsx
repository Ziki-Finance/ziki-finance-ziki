import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
vi.mock("@/components/local-time", () => ({ LocalTime: () => <span>Today</span> }));
vi.mock("@/lib/public-feedback-ideas", () => ({ feedbackSubmitterName: () => "Reporter" }));
import { PublicFeedbackIdeas } from "@/components/public-feedback-ideas";
import type { FeedbackIdea } from "@/lib/public-feedback-ideas";
const ideas: FeedbackIdea[] = Array.from({ length: 9 }, (_, index) => ({
  number: index + 1, title: `Report ${index + 1}`, summary: null, description: "Details", status: "open", reviewState: null, reviewVerificationsNeeded: null,
  createdAt: new Date(), updatedAt: new Date(), reporter: { name: "Reporter" }, publicSubmission: null,
  type: null, issue: null, project: { name: "Web", slug: "web", visibility: "public", organisation: { name: "Team", slug: "team" } }, _count: { reviews: 0 },
}));
it("limits the product preview to seven and links to its full list without Show more", () => {
  const html = renderToStaticMarkup(<PublicFeedbackIdeas orgSlug="team" ideas={ideas} viewAllHref="/team/feedback?view=ideas&project=web" />);
  expect((html.match(/<li /g) ?? [])).toHaveLength(7);
  expect(html).toContain("Report 7");
  expect(html).not.toContain("Report 8");
  expect(html).toContain("Show all feedback");
  expect(html).toContain("project=web");
  expect(html).not.toContain("Show more");
});
it("renders every server-paginated result and its pagination controls on the full list", () => {
  const html = renderToStaticMarkup(<PublicFeedbackIdeas orgSlug="team" ideas={ideas} pagination={<nav>Previous Next</nav>} />);
  expect((html.match(/<li /g) ?? [])).toHaveLength(9);
  expect(html).toContain("Previous Next");
});

it("shows where an idea held for review stands, and nothing once it is rejected (#jev-review)", () => {
  const held = { ...ideas[0], reviewState: "needs_review" as const, reviewVerificationsNeeded: 1, _count: { reviews: 0 } };
  const html = renderToStaticMarkup(<PublicFeedbackIdeas orgSlug="team" ideas={[held]} />);
  expect(html).toContain("Needs review (0 of 1)");
  expect(html).not.toContain("vote");
  const rejected = renderToStaticMarkup(<PublicFeedbackIdeas orgSlug="team" ideas={[{ ...held, status: "rejected", reviewState: "rejected" }]} />);
  expect(rejected).toContain("Rejected");
  expect(rejected).not.toContain("Needs review");
});
