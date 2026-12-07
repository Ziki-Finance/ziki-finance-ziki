import { e2eDb } from "./db";
import { test, expect, clickAndSave, fileIssue, reportIssue } from "./fixtures";
import { emailFor } from "./users";

test("a report is an idea, on its own page, that people review instead of voting on (#jev-review)", async ({ page, uniq }) => {
  await reportIssue(page, uniq("Idea review check"));
  await expect(page).toHaveURL(/\/ideas\/\d+$/);
  // No OpenRouter key here, so Jev isn't asked and the idea waits for one person's review.
  await expect(page.getByRole("heading", { name: /^Review$/i })).toBeVisible();
  await expect(page.getByText(/Needs review \(0 of 1\)/).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: /Idea verdicts/i })).toHaveCount(0);
});

test("an issue at Requires confirmation takes confirmations from the comment box, shown as comments, with replies", async ({ page, uniq, width }) => {
  const url = await fileIssue(page, uniq("Confirmation entry check"));

  // A new issue starts Open when the project needs no confirmations, so put this one back at Requires confirmation.
  // Someone else reported it, so this person is independent and may confirm it.
  const prisma = e2eDb();
  try {
    const other = await prisma.user.findUniqueOrThrow({ where: { email: emailFor("admin", width) }, select: { id: true } });
    const number = Number(new URL(url).pathname.split("/").pop());
    await prisma.bug.updateMany({ where: { number, title: { contains: "Confirmation entry check" } }, data: { reporterId: other.id, beneficiaryUserId: other.id, status: "open", substatus: "requires_confirmation" } });
  } finally {
    await prisma.$disconnect();
  }
  await page.reload();

  // Before work starts there is no confirmations box: the comment box confirms, and a person lists no files.
  const comments = page.getByTestId("issue-comments");
  const summary = `Reproduced on Firefox ${Date.now()}.`;
  const composer = comments.getByRole("form", { name: "Add a comment" });
  await composer.getByRole("textbox").fill(`${summary} Opened the page, clicked Save, and got a blank page every time.`);
  await composer.getByText("I confirm this issue").click();
  await expect(composer.getByRole("switch", { name: "I confirm this issue" })).toBeChecked();
  // Wait for the save itself (#1661): the reload below must not race the write.
  await clickAndSave(page, composer.getByRole("button", { name: "Confirm", exact: true }));
  const confirmations = comments.getByTestId("confirmations-as-comments");
  await expect(confirmations.getByText(summary).first()).toBeVisible();
  await expect(confirmations.getByTestId("confirmation-verdict")).toHaveText("Confirmed");

  const reply = `Same on Chrome ${Date.now()}`;
  await confirmations.getByRole("button", { name: "Reply" }).first().click();
  const replyForm = confirmations.getByRole("form", { name: "Reply to this confirmation" });
  await replyForm.getByRole("textbox").fill(reply);
  await clickAndSave(page, replyForm.getByRole("button", { name: "Reply" }));
  await expect(confirmations.getByText(reply).first()).toBeVisible();

  // Both survive a reload: they were saved, not just drawn.
  await page.reload();
  await expect(confirmations.getByText(summary).first()).toBeVisible();
  await expect(confirmations.getByText(reply).first()).toBeVisible();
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
  const body = `Same here on Firefox ${Date.now()}`;
  await comments.getByRole("form", { name: "Add a comment" }).getByRole("textbox").fill(body);
  await clickAndSave(page, comments.getByRole("button", { name: "Comment", exact: true }));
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
  await expect(comments.getByRole("form", { name: "Add a comment" })).toHaveCount(1);
});
