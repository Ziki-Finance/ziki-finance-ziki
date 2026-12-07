import { MergerTransparencyCard } from "@/components/merger-transparency-card";
// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** The issue page's stage panels: confirmations and their banner, and judgements and merge reviews with their replies. */
const mocks = vi.hoisted(() => ({ addComment: vi.fn(), editPullRequestUrl: vi.fn(), switchWorkspace: vi.fn(), takeItBack: vi.fn() }));
vi.mock("@/app/(app)/organisations/issue-switch-action", () => ({ switchIssueWorkspaceAction: mocks.switchWorkspace }));
vi.mock("@/app/actions/take-it-back", () => ({ takeItBackAction: mocks.takeItBack }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  useParams: () => ({ org: "acme", project: "demo" }),
  usePathname: () => "/demo/1",
}));
vi.mock("@/app/actions/issues", () => ({
  addCommentAction: mocks.addComment,
  editPullRequestUrlAction: mocks.editPullRequestUrl,
}));
vi.mock("@/app/actions/idea-comments", () => ({ addIdeaCommentAction: vi.fn() }));
vi.mock("@/app/actions/confirmations", () => ({ giveConfirmationAction: vi.fn() }));
const decisionActions = vi.hoisted(() => ({ respond: vi.fn(async () => ({ ok: true as const })), agree: vi.fn(async () => ({ ok: true as const })) }));
vi.mock("@/app/actions/your-decision", () => ({ respondToCloseAction: decisionActions.respond, agreeWithCloseAction: decisionActions.agree }));

import { MergeReviewsPanel, TestVerdictsPanel, type MergeReviewView, type TestVerdictView } from "@/components/issue-review-entries";
import { IssueConfirmationsPanel, type ConfirmationEntryView, type ConfirmationsData } from "@/components/issue-confirmations";
import { TakeItBackPanel } from "@/components/take-it-back";
import { takeItBackReasonError, takeItBackState, type TakeItBackView } from "@/lib/take-it-back";
import { IssueOrganisationSwitch } from "@/components/issue-organisation-hint";
import { IssueLinks } from "@/components/issue-links";
import { CopyIssueSummaryButton } from "@/components/copy-issue-summary-button";
import { formatIssueSummary } from "@/lib/issue-share-summary";
import { ToastProvider } from "@/components/ui/toast";
import { MarketingTaskHeader } from "@/components/marketing/marketing-task-header";
import { MarketingDeliverablesPanel, type MarketingDeliveryView } from "@/components/marketing/marketing-deliverables-panel";
import { MarketingTaskDetail } from "@/components/marketing/marketing-task-detail";
import { projectRef } from "@/lib/project-paths";
import { DecisionCard } from "@/components/decision-card";
import { decisionFor, type DecisionIssue, type DecisionSuggestion } from "@/lib/your-decision";

const PR = "https://github.com/emerjent/ziki/pull/42";

const verdict: TestVerdictView = {
  id: "tv1",
  agentName: "Bob's Claude",
  by: "Bob",
  goodToMerge: false,
  summary: "Not good to merge: Save still fails.",
  description: "Clicked Save twice on the PR head in Safari; the second click does nothing.",
  pullRequestUrl: PR,
  headSha: "abc1234def",
  current: true,
  updatedAt: new Date("2026-10-29T10:00:00Z"),
  replies: [{ id: "r1", body: "Which Safari version?", authorName: "Ada", agentName: null, createdAt: new Date("2026-10-29T11:00:00Z") }],
};

const review: MergeReviewView = {
  id: "mr1",
  agentName: "Dana's Claude",
  by: "Dana",
  verdict: "accept",
  summary: "Accept: small and tested.",
  description: "Two independent testers verified the head commit.",
  pullRequestUrl: PR,
  headSha: "0123456789",
  current: false,
  updatedAt: new Date("2026-10-29T12:00:00Z"),
  replies: [],
};

beforeEach(() => vi.clearAllMocks());
afterEach(() => cleanup());

describe("shared issue workspace switch", () => {
  it("submits the exact issue, workspace, query and anchor, and allows retry after failure", async () => {
    mocks.switchWorkspace.mockResolvedValue({ error: "Switch failed. Try again." });
    window.history.replaceState(null, "", "/engineering/app/73?comment=c1#comment-c1");
    const user = userEvent.setup();
    render(<IssueOrganisationSwitch issueId="internal" currentWorkspace="Design" destination="/engineering/app/73?comment=c1" organisation={{ id: "eng", name: "Engineering", slug: "engineering", issue: { number: 73, title: "Preserve shared links", substatus: "open", projectName: "Web" } }} />);
    const button = screen.getByRole("button", { name: /Switch to Engineering and open #73/ });
    expect(screen.getByRole("link", { name: "Stay in Design" })).toHaveAttribute("href", "/home");
    await user.click(button);
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Switch failed. Try again."));
    const submitted = mocks.switchWorkspace.mock.calls[0][1] as FormData;
    expect(submitted.get("issueId")).toBe("internal");
    expect(submitted.get("organisationId")).toBe("eng");
    expect(submitted.get("returnTo")).toBe("/engineering/app/73?comment=c1#comment-c1");
    expect(button).toBeEnabled();
    await user.click(button);
    await waitFor(() => expect(mocks.switchWorkspace).toHaveBeenCalledTimes(2));
    window.history.replaceState(null, "", "/");
  });
});

describe("TestVerdictsPanel (#review-entries)", () => {
  it("shows each verdict's chip, agent, owner, summary, description, pull request and replies", () => {
    render(<TestVerdictsPanel bugId="bug1" verdicts={[verdict]} canReply />);
    expect(screen.getByRole("heading", { name: /Judgements/ })).toBeInTheDocument();
    expect(screen.getByText("Not good to merge")).toBeInTheDocument();
    expect(screen.getByText("Bob's Claude")).toBeInTheDocument();
    expect(screen.getByText("for Bob")).toBeInTheDocument();
    expect(screen.getByText(verdict.summary)).toBeInTheDocument();
    expect(screen.getByText(verdict.description)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "PR #42" })).toHaveAttribute("href", PR);
    expect(screen.getByText(/abc1234/)).toBeInTheDocument();
    expect(screen.getByText("Which Safari version?")).toBeInTheDocument();
    expect(screen.queryByText("Earlier code")).toBeNull();
  });

  it("replies to a verdict with a plain comment naming it", async () => {
    mocks.addComment.mockResolvedValue({ ok: true });
    const user = userEvent.setup();
    render(<TestVerdictsPanel bugId="bug1" verdicts={[verdict]} canReply />);
    await user.click(screen.getByRole("button", { name: "Reply" }));
    const form = screen.getByRole("form", { name: "Reply to this judgement" });
    await user.type(form.querySelector("textarea")!, "Safari 18.");
    await user.click(screen.getAllByRole("button", { name: "Reply" }).at(-1)!);
    await waitFor(() => expect(mocks.addComment).toHaveBeenCalledTimes(1));
    const [bugId, data] = mocks.addComment.mock.calls[0] as [string, FormData];
    expect(bugId).toBe("bug1");
    expect(data.get("testVerdictId")).toBe("tv1");
    expect(data.get("body")).toBe("Safari 18.");
    expect(data.get("type")).toBeNull();
  });
});

describe("MergeReviewsPanel (#review-entries)", () => {
  it("shows the manager's accept, marks a review of earlier code, and replies by mergeReviewId", async () => {
    mocks.addComment.mockResolvedValue({ ok: true });
    const user = userEvent.setup();
    render(<MergeReviewsPanel bugId="bug1" reviews={[review]} canReply />);
    expect(screen.getByRole("heading", { name: /Merge reviews/ })).toBeInTheDocument();
    expect(screen.getByText("Accept")).toBeInTheDocument();
    expect(screen.getByText("Dana's Claude")).toBeInTheDocument();
    expect(screen.getByText("Earlier code")).toBeInTheDocument();
    expect(screen.getByText(review.summary)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Reply" }));
    const form = screen.getByRole("form", { name: "Reply to this merge review" });
    await user.type(form.querySelector("textarea")!, "Thanks.");
    await user.click(screen.getAllByRole("button", { name: "Reply" }).at(-1)!);
    await waitFor(() => expect(mocks.addComment).toHaveBeenCalledTimes(1));
    expect((mocks.addComment.mock.calls[0][1] as FormData).get("mergeReviewId")).toBe("mr1");
  });
});

const entry = (id: string, by: string, at: string): ConfirmationEntryView => ({
  id,
  verdict: "confirm",
  summary: `${by} reproduced it.`,
  description: `${by}'s steps and what happened.`,
  duplicateOf: null,
  onBehalfOfUserId: `user-${id}`,
  by,
  agentName: null,
  counted: true,
  undone: false,
  updatedAt: new Date(at),
  replies: [],
});

const data: ConfirmationsData = {
  confirmations: 2,
  confirmationsNeeded: 2,
  entries: [entry("c1", "Ada", "2026-10-28T10:00:00Z"), entry("c2", "Bob", "2026-10-28T11:00:00Z")],
};


describe("IssueConfirmationsPanel past Requires confirmation", () => {
  it("is one compact card, collapsed, with who confirmed it, and expands to the entries", async () => {
    const user = userEvent.setup({ delay: null });
    render(<IssueConfirmationsPanel bugId="bug1" data={data} viewerId="viewer" block={null} summaryMaxChars={200} history confirmed />);
    const card = screen.getByTestId("confirmations-collapsed");
    const fold = card.querySelector("details")!;
    expect(fold).not.toHaveAttribute("open");
    expect(card).toHaveTextContent(/Ada.*Bob/);
    // No big banner while it is collapsed.
    expect(screen.queryByTestId("confirmation-banner")).toBeNull();
    await user.click(screen.getByText(/Confirmed by/));
    expect(fold).toHaveAttribute("open");
    expect(screen.getByText("Ada reproduced it.")).toBeVisible();
  });

  it("shows the full cards, and no Not confirmed banner, while the issue requires confirmation", () => {
    render(<IssueConfirmationsPanel bugId="bug1" data={data} viewerId="viewer" block={null} summaryMaxChars={200} confirmed={false} />);
    expect(screen.queryByTestId("confirmations-collapsed")).toBeNull();
    expect(screen.getByText("Ada reproduced it.")).toBeInTheDocument();
    // The next-step bar says what is still needed; the panel has no banner of its own.
    expect(screen.queryByTestId("confirmation-banner")).toBeNull();
    expect(screen.queryByText(/Not confirmed yet/)).toBeNull();
  });

  it("shows the green Confirmed banner, naming who confirmed it, once confirmed", () => {
    render(<IssueConfirmationsPanel bugId="bug1" data={data} viewerId="viewer" block={null} summaryMaxChars={200} confirmed />);
    const banner = screen.getByTestId("confirmation-banner");
    expect(banner).toHaveAttribute("data-confirmed", "true");
    expect(banner).toHaveTextContent(/Ada.*Bob/);
  });
});

describe("IssueLinks (#edit-pr-link)", () => {
  it("lets the contributor edit and replace a submitted pull request link, and hides Edit from other viewers", async () => {
    mocks.editPullRequestUrl.mockResolvedValue({ ok: true });
    const user = userEvent.setup();
    const nextPr = "https://github.com/emerjent/ziki/pull/99";

    const { unmount } = render(<IssueLinks links={[PR]} linkedPullRequestUrl={PR} bugId="bug1" canEditPullRequest={false} />);
    expect(screen.queryByRole("button", { name: "Edit pull request link" })).toBeNull();
    unmount();

    render(<IssueLinks links={[PR]} linkedPullRequestUrl={PR} bugId="bug1" canEditPullRequest />);
    await user.click(screen.getByRole("button", { name: "Edit pull request link" }));
    const input = screen.getByRole("textbox", { name: "Pull request URL" });
    expect(input).toHaveValue(PR);
    await user.clear(input);
    await user.type(input, nextPr);
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(mocks.editPullRequestUrl).toHaveBeenCalledTimes(1));
    const [bugId, formData] = mocks.editPullRequestUrl.mock.calls[0] as [string, FormData];
    expect(bugId).toBe("bug1");
    expect(formData.get("pullRequestUrl")).toBe(nextPr);
    expect(screen.getByRole("link", { name: "emerjent/ziki #99 · PR" })).toHaveAttribute("href", nextPr);
  });

  it("shows a validation error when the replacement pull request URL is rejected", async () => {
    mocks.editPullRequestUrl.mockResolvedValue({
      field: "pullRequestUrl",
      fieldErrors: { pullRequestUrl: "That pull request is not in this project's repository." },
    });
    const user = userEvent.setup();
    render(<IssueLinks links={[PR]} linkedPullRequestUrl={PR} bugId="bug1" canEditPullRequest />);
    await user.click(screen.getByRole("button", { name: "Edit pull request link" }));
    const input = screen.getByRole("textbox", { name: "Pull request URL" });
    await user.clear(input);
    await user.type(input, "https://github.com/other/repo/pull/10");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("That pull request is not in this project's repository."));
  });
});

describe("CopyIssueSummaryButton (#copy-issue-summary)", () => {
  it("formats a readable summary with title, status, link and excerpt", () => {
    const text = formatIssueSummary({
      number: 123,
      title: "Navigation bar overlaps content on mobile",
      substatus: "in_progress",
      projectSlug: "zedu",
      url: "https://ziki.dev/zedu/123",
      assigneeName: "Ada Lovelace",
      summary: "Mobile viewport has sticky header collision.",
      pullRequestUrl: "https://github.com/emerjent/ziki/pull/45",
    });

    expect(text).toContain("[ZEDU #123] Navigation bar overlaps content on mobile");
    expect(text).toContain("Status: In progress | Assignee: Ada Lovelace");
    expect(text).toContain("Link: https://ziki.dev/zedu/123");
    expect(text).toContain("PR: https://github.com/emerjent/ziki/pull/45");
    expect(text).toContain("Summary: Mobile viewport has sticky header collision.");
  });

  it("constructs canonical workspace route when org and project differ", () => {
    const text = formatIssueSummary({
      number: 42,
      title: "Export button unresponsive",
      substatus: "open",
      orgSlug: "acme-corp",
      projectSlug: "platform",
    });

    expect(text).toContain("[PLATFORM #42] Export button unresponsive");
    expect(text).toContain("Link: /acme-corp/platform/42");
  });

  it("copies formatted issue summary to clipboard and shows feedback", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      writable: true,
      configurable: true,
    });

    render(
      <CopyIssueSummaryButton
        issue={{
          number: 42,
          title: "Fix broken redirect",
          substatus: "open",
          orgSlug: "acme",
          projectSlug: "zedu",
          canonicalPath: "/acme/zedu/42",
          summary: "Redirect misses return parameter.",
        }}
      />,
    );

    const button = screen.getByTestId("copy-issue-summary");
    expect(button).toHaveTextContent("Copy issue summary");
    await user.click(button);

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText.mock.calls[0][0]).toContain("[ZEDU #42] Fix broken redirect");
    expect(writeText.mock.calls[0][0]).toContain("/acme/zedu/42");
    expect(button).toHaveTextContent("Copied to clipboard");
  });

  it("falls back to execCommand when async clipboard API rejects with permission denied", async () => {
    const user = userEvent.setup();
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: vi.fn().mockRejectedValue(new Error("Permission denied")),
      },
      writable: true,
      configurable: true,
    });
    const execCommand = vi.fn().mockReturnValue(true);
    document.execCommand = execCommand;

    render(
      <CopyIssueSummaryButton
        issue={{
          number: 10,
          title: "Fallback test",
          substatus: "open",
          projectSlug: "test",
        }}
      />,
    );

    const button = screen.getByTestId("copy-issue-summary");
    await user.click(button);

    expect(execCommand).toHaveBeenCalledWith("copy");
    expect(button).toHaveTextContent("Copied to clipboard");
  });

  it("does not report success when clipboard copy fails", async () => {
    const user = userEvent.setup();
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: vi.fn().mockRejectedValue(new Error("Not allowed")),
      },
      writable: true,
      configurable: true,
    });
    const execCommand = vi.fn().mockReturnValue(false);
    document.execCommand = execCommand;

    render(
      <ToastProvider>
        <CopyIssueSummaryButton
          issue={{
            number: 11,
            title: "Failure test",
            substatus: "open",
            projectSlug: "test",
          }}
        />
      </ToastProvider>,
    );

    const button = screen.getByTestId("copy-issue-summary");
    await user.click(button);

    expect(button).not.toHaveTextContent("Copied to clipboard");
    expect(button).toHaveTextContent("Copy issue summary");
    expect(screen.getByText("Could not copy issue summary.")).toBeInTheDocument();
  });
});

describe("Marketing task detail (M-UI-4)", () => {
  it("deduplicates badge when taskType name is Marketing", () => {
    render(
      <MarketingTaskHeader
        number={43}
        title="Author Technical Deep-Dive Article"
        description="Write deep-dive."
        status="open"
        substatus="open"
        taskType={{ id: "t-mkt", name: "Marketing" }}
        revisionCount={0}
        maxRevisions={2}
        projectSlug={projectRef("acme", "ziki")}
        createdAt={new Date("2026-11-01T12:00:00Z")}
      />
    );
    const marketingBadges = screen.getAllByText("Marketing");
    expect(marketingBadges.length).toBe(1);
  });

  it("renders external deliverable links with domain formatting", () => {
    const deliveries: MarketingDeliveryView[] = [
      {
        id: "del-1",
        agentName: "Creative Claude",
        by: "Fabian",
        summary: "Teaser video render and social banner assets",
        description: "Uploaded assets.",
        deliverableUrls: ["https://figma.com/design/sample123"],
        screenshots: [],
        current: true,
        updatedAt: new Date("2026-11-02T10:00:00Z"),
        replies: [],
      },
    ];

    render(
      <MarketingDeliverablesPanel
        bugId="bug-1"
        deliveries={deliveries}
        isInProgress={false}
        canReply={true}
      />
    );

    const figmaLink = screen.getByRole("link", { name: /figma\.com/ });
    expect(figmaLink).toHaveAttribute("href", "https://figma.com/design/sample123");
    expect(screen.getByText("figma.com")).toBeInTheDocument();
  });

  it("shows work delivered as Markdown as a file, which opens a reader that renders it safely", async () => {
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value: vi.fn() });
    render(
      <MarketingDeliverablesPanel
        bugId="bug-1"
        canReply={false}
        deliveries={[{
          id: "del-2", agentName: "Writer", by: "Fabian", summary: "Wrote the launch post.", description: "Checked it.",
          deliverableText: "# The launch post\n\nThree words here. <script>alert(1)</script>",
          current: true, updatedAt: new Date("2026-11-02T10:00:00Z"), replies: [],
        }]}
      />,
    );

    // A file until it is opened: the work's text isn't on the page yet.
    expect(screen.queryByRole("heading", { name: "The launch post" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Delivered work.*click to open/ }));

    expect(screen.getByRole("heading", { name: "The launch post", hidden: true })).toBeInTheDocument();
    expect(document.querySelector("dialog script")).toBeNull();
  });

  it("switches tabs between pipeline sections and activates discussion on hash", () => {
    const bug = {
      id: "bug-mkt-1",
      number: 101,
      title: "Write Q4 Launch Thread on X",
      description: "Draft 8-tweet thread.",
      status: "in_progress" as const,
      substatus: "in_progress" as const,
      revisionCount: 1,
      createdAt: new Date("2026-11-04T00:00:00Z"),
      type: { id: "t2", name: "Social Copy" },
      project: { slug: projectRef("acme", "ziki") },
    };

    const { container } = render(
      <MarketingTaskDetail
        bug={bug}
        revisionLimit={2}
        holds={[{
          id: "hold-1",
          agentId: "agent-copy",
          agentName: "Copy Agent",
          agentUsername: "copy-agent",
          personName: "Fabian",
          personId: "user-fabian",
          personImage: null,
          via: "claim",
          dispatcherName: null,
          status: "active",
          phase: "working",
          claimedAt: new Date("2026-11-04T01:00:00Z"),
          createdAt: new Date("2026-11-04T01:00:00Z"),
          windowEndsAt: null,
          clockStartedAt: new Date("2026-11-04T01:00:00Z"),
          warnAt: null,
          reopenAt: null,
          expireAt: null,
          deliveredAt: null,
          frozen: false,
          agentPaused: false,
        }]}
        deliveries={[]}
        reviews={[]}
        commentsSlot={<div data-testid="comments-content">Comments Content</div>}
        commentsCount={2}
        canReply={true}
      />
    );

    const deliverablesPanel = container.querySelector("#panel-deliverables");
    const reviewsPanel = container.querySelector("#panel-reviews");
    const discussionPanel = container.querySelector("#panel-discussion");

    // In-progress defaults to deliverables
    expect(deliverablesPanel).not.toHaveAttribute("hidden");

    // Click the Peer Reviews tab
    fireEvent.click(screen.getByRole("tab", { name: /Peer Reviews/i }));
    expect(reviewsPanel).not.toHaveAttribute("hidden");
    expect(deliverablesPanel).toHaveAttribute("hidden");

    // Simulate #comments hash navigation
    window.location.hash = "#comments";
    fireEvent(window, new HashChangeEvent("hashchange"));
    expect(discussionPanel).not.toHaveAttribute("hidden");
  });
});

describe("A decision about your work (#your-decisions)", () => {
  const closed: DecisionIssue = {
    status: "closed",
    isDeleted: false,
    reporterId: "alice",
    beneficiaryUserId: "alice",
    closeReason: "duplicate",
    closeEvidence: "Same steps and screen as #9, filed first.",
    duplicateOf: { number: 9, title: "Resources tabs are empty" },
  };
  const vote = (onBehalfOfUserId: string, by: string, votes = 1, reason = "duplicate"): DecisionSuggestion => ({
    reason, votes, summary: `${by}: #9 owns this work.`, evidence: null, onBehalfOfUserId, by, agentName: `${by}'s Claude`,
  });
  const suggestions = [vote("cara", "Cara", 2), vote("alice", "Alice"), vote("bob", "Bob"), vote("dan", "Dan", 1, "not_planned")];
  const decide = (issue: DecisionIssue, viewerId: string, list = suggestions) =>
    decisionFor({ issue, viewerId, suggestions: list, threshold: 3, decidedAt: new Date("2026-11-05T10:00:00Z") });

  it("tells the owner who closed their issue and with what: other people's votes for the reason it closed with", () => {
    const decision = decide(closed, "alice")!;
    expect(decision.voters.map((voter) => voter.by)).toEqual(["Cara", "Bob"]);
    expect(decision.votes).toBe(3);
    expect(decision.evidence).toBe(closed.closeEvidence);
    // The person it is for sees it too, not only the reporter.
    expect(decide({ ...closed, reporterId: "agent-owner" }, "alice")).not.toBeNull();
  });

  it("shows nothing to anyone else, for a withdrawal or a deleted issue, before it closes, or when only the owner voted", () => {
    expect(decide(closed, "bob")).toBeNull();
    expect(decide({ ...closed, closeReason: "withdrawn" }, "alice")).toBeNull();
    expect(decide({ ...closed, isDeleted: true }, "alice")).toBeNull();
    expect(decide({ ...closed, status: "open", closeReason: null }, "alice")).toBeNull();
    expect(decide(closed, "alice", [vote("alice", "Alice", 3)])).toBeNull();
  });

  it("sends the owner's reply with their evidence, or their agreement", async () => {
    const user = userEvent.setup({ delay: null });
    render(<DecisionCard issueId="bug1" decision={decide(closed, "alice")!} />);
    await user.click(screen.getByRole("button", { name: "I agree" }));
    expect(decisionActions.agree).toHaveBeenCalledWith("bug1");
    await user.click(screen.getByRole("button", { name: "Respond" }));
    await user.type(screen.getByLabelText(/Your side/), "Mine is about the mobile page; #9 is desktop only.");
    await user.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(decisionActions.respond).toHaveBeenCalledWith("bug1", "Mine is about the mobile page; #9 is desktop only."));
  });

  it("says a manager can reopen only a not-reproducible close", async () => {
    const user = userEvent.setup({ delay: null });
    const notReproducible = decide({ ...closed, closeReason: "not_reproducible", duplicateOf: null }, "alice", [vote("cara", "Cara", 3, "not_reproducible")])!;
    render(<DecisionCard issueId="bug1" decision={notReproducible} />);
    await user.click(screen.getByRole("button", { name: "Respond" }));
    expect(screen.getByText(/A manager can reopen it with your fresh reproduction/)).toBeInTheDocument();
  });

  it("folds to one line once the owner agreed", () => {
    render(<DecisionCard issueId="bug1" decision={decide({ ...closed, closeAgreedAt: new Date("2026-11-05T11:00:00Z") }, "alice")!} />);
    expect(screen.getByTestId("decision-agreed")).toHaveTextContent(/You agreed with this decision/);
    expect(screen.queryByRole("button", { name: "Respond" })).toBeNull();
  });
});

describe("MergerTransparencyCard (#merger-transparency)", () => {
  it("renders live queue position, total in queue, estimated wait and merger agent name", () => {
    render(
      <MergerTransparencyCard queuePosition={2} totalInQueue={5} estimatedWaitMinutes={6} mergerAgentName="merger-bot" precedingPrNumber={123} />
    );
    expect(screen.getByRole("heading", { name: /Merger Queue & Pre-Flight Status/ })).toBeInTheDocument();
    expect(screen.getByText("#2")).toBeInTheDocument();
  });
  it("handles head of queue cleanly", () => {
    render(<MergerTransparencyCard queuePosition={1} totalInQueue={1} estimatedWaitMinutes={0} />);
    expect(screen.getByText("#1")).toBeInTheDocument();
  });
});

const takeItBackView: TakeItBackView = {
  state: "available",
  issueId: "bug1",
  issueNumber: 851,
  title: "Save drops the session",
  mergedAt: "2026-10-29T10:00:00Z",
  endsAt: "2026-11-28T10:00:00Z",
  pullRequestUrl: "https://github.com/emerjent/ziki/pull/42",
  filesUrl: "https://api.github.com/repos/emerjent/ziki/pulls/42/files?per_page=100",
  mergeCommitSha: "abc1234def",
  mergedInto: "main",
  existing: null,
};

describe("TakeItBackPanel (#851)", () => {
  it("previews the merged files, needs a reason, and asks before creating the revert", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => [{ filename: "src/login.ts", additions: 3, deletions: 1 }] });
    vi.stubGlobal("fetch", fetchMock);
    mocks.takeItBack.mockResolvedValue({ ok: true, issueNumber: 9 });
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    const user = userEvent.setup({ delay: null });
    render(<TakeItBackPanel view={takeItBackView} />);

    await user.click(screen.getByRole("button", { name: "Take it back" }));
    expect(await screen.findByText("src/login.ts")).toBeInTheDocument();
    expect(screen.getByText(/1 file .* \+3/)).toBeInTheDocument();
    expect(screen.getByLabelText("Why are you taking it back?")).toBeRequired();

    await user.type(screen.getByLabelText("Why are you taking it back?"), "The save path now drops the session cookie.");
    await user.click(screen.getByRole("button", { name: "Create revert issue" }));
    await waitFor(() => expect(mocks.takeItBack).toHaveBeenCalledTimes(1));
    const formData = mocks.takeItBack.mock.calls[0][1] as FormData;
    expect(formData.get("issueId")).toBe("bug1");
    expect(formData.get("reason")).toBe("The save path now drops the session cookie.");
    expect(confirm).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("only lets an owner or admin request it, once, within 30 days", () => {
    expect(takeItBackState({ status: "resolved", membershipRole: "member", mergedAt: new Date() }).kind).toBe("not_allowed");
    expect(takeItBackState({ status: "resolved", membershipRole: "owner", mergedAt: new Date() }).kind).toBe("available");
    expect(takeItBackState({ status: "resolved", membershipRole: "admin", mergedAt: new Date() }).kind).toBe("available");
    expect(takeItBackState({ status: "open", membershipRole: "owner", mergedAt: new Date() }).kind).toBe("not_merged");
    expect(takeItBackState({ status: "resolved", membershipRole: "owner", mergedAt: new Date(Date.now() - 31 * 86400000) }).kind).toBe("too_old");
    expect(takeItBackState({ status: "resolved", membershipRole: "owner", mergedAt: new Date(), existing: { id: "r1", number: 9, status: "open", substatus: "open" } }).kind).toBe("already_requested");
    expect(takeItBackReasonError("")).toBeTruthy();
    expect(takeItBackReasonError("why")).toBeTruthy();
    expect(takeItBackReasonError("The merge broke saves.")).toBeNull();
  });
});


describe("AttachmentList (#attachment-preview)", () => {
  it("opens an attachment in a preview on a plain click, steps with the arrow keys, keeps ctrl-click as a new tab, and closes", async () => {
    const dialogOpen = new WeakSet<HTMLDialogElement>();
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value(this: HTMLDialogElement) { this.setAttribute("open", ""); dialogOpen.add(this); } });
    Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value(this: HTMLDialogElement) { this.removeAttribute("open"); dialogOpen.delete(this); this.dispatchEvent(new Event("close")); } });
    const { AttachmentList } = await import("@/components/attachment-list");
    render(
      <AttachmentList
        attachments={[
          { id: "a1", filename: "shot.png", contentType: "image/png", size: 2048 },
          { id: "a2", filename: "spec.pdf", contentType: "application/pdf", size: 4096 },
        ]}
      />,
    );

    // Ctrl-click leaves the link alone (its own new tab), so no preview opens.
    const pdfLink = screen.getByRole("link", { name: /spec\.pdf/ });
    expect(fireEvent.click(pdfLink, { ctrlKey: true })).toBe(true);
    expect(screen.queryByRole("dialog", { name: "spec.pdf" })).not.toBeInTheDocument();

    // A plain click opens the preview instead of navigating to the file.
    expect(fireEvent.click(pdfLink)).toBe(false);
    const dialog = await screen.findByRole("dialog", { name: "spec.pdf" });
    expect(dialog).toHaveTextContent("2 of 2");
    expect(dialog.querySelector("iframe")).toHaveAttribute("src", expect.stringContaining("/api/attachments/a2"));

    // The arrow keys step to the other attachment.
    fireEvent.keyDown(document, { key: "ArrowRight" });
    expect(await screen.findByRole("dialog", { name: "shot.png" })).toHaveTextContent("1 of 2");

    // The close button closes it.
    await userEvent.click(screen.getAllByRole("button", { name: "Close preview" })[1]);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});

describe("Last updated on the issue page (#1640)", () => {
  it("is the latest of the issue's own change, its history, its newest comment and its newest delivery", async () => {
    const { issueLastUpdatedAt } = await import("@/lib/issue-last-updated");
    const row = new Date("2026-12-01T10:00:00Z");
    const db = (activity: Date | null, comment: Date | null, delivery: Date | null) =>
      ({
        bugActivity: { findFirst: vi.fn(async () => (activity ? { createdAt: activity } : null)) },
        comment: { findFirst: vi.fn(async () => (comment ? { createdAt: comment, editedAt: null } : null)) },
        delivery: { findFirst: vi.fn(async () => (delivery ? { updatedAt: delivery } : null)) },
      }) as never;

    // A comment after the last move counts as an update.
    expect(await issueLastUpdatedAt(db(new Date("2026-12-02T10:00:00Z"), new Date("2026-12-03T10:00:00Z"), null), "b1", row)).toEqual(
      new Date("2026-12-03T10:00:00Z"),
    );
    // So does a delivery.
    expect(await issueLastUpdatedAt(db(null, null, new Date("2026-12-04T10:00:00Z")), "b1", row)).toEqual(new Date("2026-12-04T10:00:00Z"));
    // With nothing newer, it is the issue's own last write.
    expect(await issueLastUpdatedAt(db(null, null, null), "b1", row)).toEqual(row);
  });
});
