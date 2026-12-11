import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
vi.mock("@/components/local-time", () => ({ LocalTime: () => <span>Today</span> }));
vi.mock("@/components/rich-text", () => ({ RichText: ({ content }: { content: string }) => <p>{content}</p> }));
vi.mock("@/components/feedback-detail-copy", () => ({ FeedbackDetailCopy: () => <button>Copy tracking link</button> }));
vi.mock("@/lib/auth-helpers", () => ({ optionalUser: async () => null }));
import { FeedbackDetail } from "@/components/feedback-detail";
const idea = {
  number: 33, title: "Save fails", summary: "Save failed", description: "Tap Save on mobile", status: "open" as const,
  reviewState: "needs_escalated_review" as const, reviewVerificationsNeeded: 2,
  createdAt: new Date(), updatedAt: new Date(), reporter: { name: "Guest" }, publicSubmission: null, type: null,
  project: { name: "Web", slug: "web", visibility: "public" as const, organisation: { name: "Team", slug: "team" } }, issue: null,
  _count: { reviews: 1 },
};
it("shows where review stands, with no votes and no voting control (#jev-review)", () => {
  const html = renderToStaticMarkup(<FeedbackDetail idea={idea} />);
  expect(html).toContain("Needs escalated review (1 of 2)");
  expect(html).toContain("The team is reviewing it before it becomes an issue.");
  expect(html).not.toContain("verdict");
  expect(html).not.toContain("Net votes");
  expect(html).not.toContain("Report timeline");
  expect(html).not.toContain("Copy tracking link");
});
it("offers the private receipt and tracking actions only when authorized paths are provided", () => {
  const html = renderToStaticMarkup(<FeedbackDetail idea={idea} confirmationHref="/private?view=confirmation" trackingPath="/private" />);
  expect(html).toContain('href="/private?view=confirmation"');
  expect(html).toContain("Copy tracking link");
});
it("shows no review badge once the idea left review", () => {
  const rejected = renderToStaticMarkup(<FeedbackDetail idea={{ ...idea, status: "rejected", reviewState: "rejected" }} />);
  expect(rejected).not.toContain("Needs escalated review");
  expect(rejected).toContain("The feedback was reviewed and rejected.");
  const waiting = renderToStaticMarkup(<FeedbackDetail idea={{ ...idea, reviewState: null }} />);
  expect(waiting).toContain("Waiting for review.");
});
