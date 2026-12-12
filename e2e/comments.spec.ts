import { e2eDb } from "./db";
import { test, expect, clickAndSave, fileIssue, reportIssue } from "./fixtures";

test("a report is a ticket in Feedback, on its own page, that people review instead of voting on (#jev-review)", async ({ page, uniq }) => {
  await reportIssue(page, uniq("Ticket review check"));
  await expect(page).toHaveURL(/\/\d+$/);
  // No OpenRouter key here, so Jev isn't asked and the ticket waits in Feedback for one person's review.
  const approval = page.getByRole("complementary").getByRole("region", { name: "Ticket approval" });
  await expect(approval.getByRole("heading", { name: /^Approval$/i })).toBeVisible();
  await expect(approval.getByText(/Needs review \(0 of 1\)/)).toBeVisible();
  await expect(page.getByRole("heading", { name: /Idea verdicts/i })).toHaveCount(0);
});

test("an Open issue has no confirmation step: the chat box only comments or plans (#one-ticket, #1713)", async ({ page, uniq }) => {
  await fileIssue(page, uniq("No confirmation check"));
  const composer = page.getByTestId("ticket-chat");
  await expect(composer).toBeVisible();
  await expect(composer.getByText("I confirm this issue")).toHaveCount(0);
  await expect(page.getByTestId("confirmations-as-comments")).toHaveCount(0);
});

test("an Open issue says nobody holds it and takes comments and replies; in progress it still takes them", async ({ page, uniq }) => {
  const url = await fileIssue(page, uniq("Open comments check"));
  const number = Number(new URL(url).pathname.split("/").pop());
  const setStatus = async (status: "open" | "in_progress") => {
    const prisma = e2eDb();
    try {
      // Open · Open or In progress: the substatus has the same name (#substatus).
      await prisma.bug.updateMany({ where: { number, title: { contains: "Open comments check" } }, data: { status, substatus: status } });
    } finally {
      await prisma.$disconnect();
    }
  };
  await setStatus("open");
  await page.reload();

  // Nobody has it: there is no holder box.
  await expect(page.getByTestId("holder-box")).toHaveCount(0);

  const comments = page.getByTestId("issue-comments");
  const chat = page.getByTestId("ticket-chat");
  const body = `Same here on Firefox ${Date.now()}`;
  // #1713: one chat box on the ticket. With no LLM key here, Ziki posts what was said as a comment.
  await chat.getByRole("textbox").fill(body);
  await clickAndSave(page, chat.getByRole("button", { name: "Send", exact: true }));
  // The reply below quotes the comment, so match the comment itself: the first.
  await expect(comments.getByText(body).first()).toBeVisible();

  const reply = `Fixed by clearing the cache ${Date.now()}`;
  await comments.getByRole("button", { name: "Reply" }).first().click();
  const replyForm = comments.getByRole("form", { name: "Reply to this comment" });
  await replyForm.getByRole("textbox").fill(reply);
  await clickAndSave(page, replyForm.getByRole("button", { name: "Reply" }));
  await expect(comments.getByText(reply)).toBeVisible();

  // Both survive a reload: they were saved, not just drawn.
  await page.reload();
  await expect(comments.getByText(body).first()).toBeVisible();
  await expect(comments.getByText(reply)).toBeVisible();

  // In progress, the comments stay and the issue still takes new ones: helpful comments are welcome at any stage.
  await setStatus("in_progress");
  await page.reload();
  await expect(comments.getByText(body).first()).toBeVisible();
  await expect(page.getByTestId("ticket-chat")).toHaveCount(1);
});
