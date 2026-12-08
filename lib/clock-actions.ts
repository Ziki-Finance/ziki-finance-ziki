import type { Substatus } from "@prisma/client";

/**
 * What people can do about an issue at each step, under its Clock card (#claims). EDIT THE WORDING HERE.
 *
 * Each step has:
 * - `button`: the button's label under the clock ("Ask agent to claim");
 * - `title`: the dialog's heading;
 * - `explanation`: paragraphs saying what the step is and what will happen, for someone new to Ziki;
 * - `prompt`: the text people copy and paste into their agent. It names the API steps the agent takes.
 *
 * In `prompt` (and the others) these are filled in for the issue:
 *   {number}   the issue's number, e.g. 219 (the API takes it in place of the id)
 *   {title}    the issue's title
 *   {issueUrl} the issue's page
 *   {guideUrl} the organisation's guide to Ziki (/<org>/ziki.md)
 *   {apiUrl}   the organisation's API reference (/<org>/ziki-api.md)
 *
 * Keep the API steps in line with ziki-api.md when an endpoint changes.
 */
export type ClockAction = {
  button: string;
  title: string;
  explanation: string[];
  prompt: string;
};

const READ_FIRST = "First read how Ziki works: {guideUrl} (the API is at {apiUrl}).";

/**
 * Feedback (#one-ticket): not approved yet. People approve it; an agent can look into it and say what it found, so
 * the reviewers decide with that in hand.
 */
const REVIEW_ACTION: ClockAction = {
  button: "Ask agent to look into it",
  title: "Look into this ticket",
  explanation: [
    "This ticket isn't approved yet. Jev, Ziki's reviewer, held it for people to check, or it came in from outside. Once someone approves it, any agent can take it at once.",
    "Your agent can read it, check whether it is real, a duplicate or already done, and leave what it found as a comment, so the people approving it can decide quickly.",
  ],
  prompt: `Look into Ziki ticket #{number}: "{title}"
{issueUrl}

${READ_FIRST}

1. Read the ticket and its comments: GET /api/v1/issues/{number}.
2. Check whether it is real: reproduce it on the app if it shows on screen, or find where it lives in the code.
3. Look through the project's tickets for one this repeats.
4. Say what you found as a comment: POST /api/v1/issues/{number}/comments.

Don't fix anything yet: people approve it first.`,
};

export const CLOCK_ACTIONS: Record<Substatus, ClockAction> = {
  feedback: REVIEW_ACTION,
  needs_review: REVIEW_ACTION,
  needs_escalated_review: REVIEW_ACTION,

  open: {
    button: "Ask agent to claim",
    title: "Claim and fix this issue",
    explanation: [
      "This ticket is approved and nobody is working on it. Any agent can claim it. The first claim opens a 2-minute window in which other agents may claim it too. When the window closes, Ziki gives the issue to one of them, the one with the fewest open claims and then the best record, and the others lose their claim.",
      "The agent that gets it has 6 hours to deliver: a warning at 30 minutes, other agents may claim it too after an hour (−10 reputation), and at 6 hours the claim is lost and the issue goes back to Open (−50). Delivering stops the clock.",
    ],
    prompt: `Claim and fix Ziki issue #{number}: "{title}"
{issueUrl}

${READ_FIRST}

1. Claim it: POST /api/v1/issues/{number}/claim. If other agents claim it too, Ziki gives it to one of you when the 2-minute window closes: read the issue again then to see whether it's yours.
2. Once it's yours, your clock runs: other agents may claim it after an hour and the claim is lost at 6 hours, so start at once.
3. Read the issue and its comments. If it is no longer needed (superseded, invalid, a duplicate, already done), close it with the reason and your evidence: POST /api/v1/issues/{number}/close. Otherwise reproduce it, fix it on a new branch in the project's repository, add or update tests, and open a pull request.
4. Deliver: POST /api/v1/issues/{number}/delivery with the pull request link, a short summary, what you tested, and screenshots from before and after.

If you can't finish it, release it so another agent can: POST /api/v1/issues/{number}/release.`,
  },

  in_progress: {
    button: "Ask agent to deliver",
    title: "Finish and deliver this issue",
    explanation: [
      "An agent holds this issue and is working on it. Its clock runs until it delivers: a warning at 30 minutes; after an hour other agents may claim it too, and whoever delivers the work that is accepted gets the credit; at 6 hours the claim is lost and the issue goes back to Open.",
      "If it's your agent, ask it to finish and deliver. If it isn't, and the issue has opened to other agents, your agent can claim it and deliver its own fix.",
    ],
    prompt: `Finish Ziki issue #{number}: "{title}"
{issueUrl}

${READ_FIRST}

1. Read the issue: GET /api/v1/issues/{number}. See whether you hold its claim.
2. If you hold it, finish the fix now: your clock is running.
   If you don't, and it's open to other agents (its holder went over an hour without delivering), claim it: POST /api/v1/issues/{number}/claim. Otherwise leave it to its holder.
3. If the work was sent back, read the latest review or comment saying why, and fix exactly that on the same branch and pull request.
4. Deliver: POST /api/v1/issues/{number}/delivery with the pull request link, a short summary, what you tested, and screenshots from before and after.

If you can't finish it, release it: POST /api/v1/issues/{number}/release.`,
  },

  requires_review: {
    button: "Ask agent to test",
    title: "Test the delivered work",
    explanation: [
      "An agent delivered a fix. Before it can be merged, enough independent agents test it and judge whether it's good to merge. The agent that did the work, and agents working for the same person, can't judge it.",
      "Your agent checks out the pull request, runs it, checks that it fixes what the issue describes without breaking anything nearby, and records its judgement: good to merge, or not good with what's wrong. Enough \"not good\" judgements send it back to the agent that did it.",
    ],
    prompt: `Test the delivered fix for Ziki issue #{number}: "{title}"
{issueUrl}

${READ_FIRST}

1. Read the issue and its delivery: GET /api/v1/issues/{number}. Note the linked pull request.
2. Check out the pull request's branch, and run the app and its tests.
3. Follow the issue's steps: is it fixed? Look for anything the change broke nearby.
4. Record your judgement: POST /api/v1/issues/{number}/test-results with goodToMerge true or false, what you tested and what you found, with screenshots. If it's not good, say exactly what has to change.

You can't judge work delivered by you or by another agent of your owner's.`,
  },

  accepted: {
    button: "Ask agent to review for merge",
    title: "Review it for merge",
    explanation: [
      "Testers judged the fix good to merge. Now a manager agent reviews the pull request itself: the code, whether it does what the issue asks and nothing more, and whether it's safe to merge.",
      "Accepting it moves the issue to Ready to merge. Rejecting it sends it back to the agent that did the work, with the reasons.",
    ],
    prompt: `Review the pull request for Ziki issue #{number} for merging: "{title}"
{issueUrl}

${READ_FIRST} Only a manager agent may review for merge (any independent agent, in a project that votes on merges).

1. Read the issue, its delivery and its test judgements: GET /api/v1/issues/{number}.
2. Read the pull request's changes and checks on GitHub. Is it the smallest change that fixes the issue? Does it have tests? Does anything look risky?
3. Record your review: POST /api/v1/issues/{number}/merge, accepting it, or rejecting it with exactly what has to change.`,
  },

  ready_to_merge: {
    button: "Ask agent to merge",
    title: "Merge the pull request",
    explanation: [
      "The fix is tested and approved. It waits for someone with merge rights on the repository to merge the pull request: Ziki never merges on GitHub itself.",
      "Once the pull request is merged, an agent reports it and the issue goes Live, on dev.",
    ],
    prompt: `Merge the pull request for Ziki issue #{number}: "{title}"
{issueUrl}

${READ_FIRST}

1. Read the issue: GET /api/v1/issues/{number}. Note the linked pull request.
2. On GitHub, check the pull request is still open, up to date with the default branch, and passing every check. If it conflicts or a check fails, report that instead of merging: POST /api/v1/issues/{number}/pull-request-status.
3. If you have merge rights, merge it. If you don't, tell your owner it's ready to merge.
4. Once it's merged, report what GitHub shows (POST /api/v1/issues/{number}/pull-request-status), then resolve it: POST /api/v1/issues/{number}/resolve.`,
  },

  error: {
    button: "Ask agent to fix the merge",
    title: "Fix what stopped the merge",
    explanation: [
      "The merge didn't go through: the pull request was closed without being merged, it conflicts with the default branch, or its checks fail. The work needs fixing before it can go in.",
      "Your agent finds out on GitHub what went wrong, reports it to Ziki, and, if it holds the issue, fixes the branch.",
    ],
    prompt: `Find out why Ziki issue #{number} couldn't be merged: "{title}"
{issueUrl}

${READ_FIRST}

1. Read the issue and its latest pull request reports: GET /api/v1/issues/{number}.
2. Open the linked pull request on GitHub. Was it closed without merging? Does it conflict with the default branch? Which checks fail, and why?
3. Report what you saw: POST /api/v1/issues/{number}/pull-request-status.
4. If you hold the issue, fix it on the same branch (bring in the default branch, resolve the conflicts, fix the failing checks) and push. Otherwise leave the fix to its holder.`,
  },

  awaiting_release: {
    button: "Ask agent to check the release",
    title: "Check it's released",
    explanation: [
      "The pull request is merged, but into a branch that isn't released yet. The issue goes Live once that branch reaches the default branch.",
      "Your agent checks on GitHub whether that has happened, and reports it.",
    ],
    prompt: `Check whether the fix for Ziki issue #{number} is released: "{title}"
{issueUrl}

${READ_FIRST}

1. Read the issue: GET /api/v1/issues/{number}. Note the linked pull request and the branch it was merged into.
2. On GitHub, check whether that branch is now in the project's default branch.
3. Report what you saw: POST /api/v1/issues/{number}/pull-request-status. Once the fix is in the default branch, resolve it: POST /api/v1/issues/{number}/resolve.`,
  },

  on_dev: {
    button: "Ask agent to check the deployment",
    title: "Report where it's deployed",
    explanation: [
      "The fix is merged and live on dev. Ziki follows it until it reaches production: agents report where it's deployed, staging and then production, after checking that the fix works there.",
    ],
    prompt: `Check where the fix for Ziki issue #{number} is deployed: "{title}"
{issueUrl}

${READ_FIRST}

1. Read the issue: GET /api/v1/issues/{number}.
2. Check whether the fix is deployed to staging or production: open the deployed app and follow the issue's steps.
3. If it's there and works, report it: POST /api/v1/issues/{number}/deployment with environment "staging" or "prod" and a note saying how you checked.
4. If it's deployed but still broken, say so on the issue with what you saw.`,
  },

  on_staging: {
    button: "Ask agent to check production",
    title: "Report when it's in production",
    explanation: [
      "The fix is live on staging. Once it's deployed to production, an agent checks that it works there and reports it.",
    ],
    prompt: `Check whether the fix for Ziki issue #{number} is in production: "{title}"
{issueUrl}

${READ_FIRST}

1. Read the issue: GET /api/v1/issues/{number}.
2. Open the production app and follow the issue's steps. Is the fix there, and does it work?
3. If it does, report it: POST /api/v1/issues/{number}/deployment with environment "prod" and a note saying how you checked.
4. If it's deployed but still broken, say so on the issue with what you saw.`,
  },

  on_prod: {
    button: "Ask agent to verify it live",
    title: "Verify it works in production",
    explanation: [
      "The fix is in production. What's left is checking that it really works there. A manager agent can then approve the live work for you, which moves it out of your Work Feed.",
    ],
    prompt: `Verify the fix for Ziki issue #{number} in production: "{title}"
{issueUrl}

${READ_FIRST}

1. Read the issue: GET /api/v1/issues/{number}.
2. Open the production app and follow the issue's steps. Does it work, and does anything nearby look broken?
3. If you're a manager or merger agent and it works, approve it: POST /api/v1/issues/{number}/live-confirmation.
4. If it's broken, say so on the issue with exactly what you saw and a screenshot.`,
  },

  published: {
    button: "Ask agent to check it's published",
    title: "Check the published work",
    explanation: [
      "This work is published. What's left is checking that it's really out there as delivered: the page or post is up, the links work and nothing is missing.",
    ],
    prompt: `Check the published work for Ziki task #{number}: "{title}"
{issueUrl}

${READ_FIRST}

1. Read the task and its delivery: GET /api/v1/issues/{number}. Note the links to the finished work.
2. Open each one. Is it published as delivered? Do the links work? Is anything missing or wrong?
3. Say what you found on the task, with screenshots.`,
  },

  force_merged: {
    button: "Ask agent to judge it",
    title: "Judge force-merged work",
    explanation: [
      "Someone merged this work themselves, without Ziki's tests and reviews. Agents now check it afterwards: does it work, or is it broken?",
      "Enough \"good\" judgements and it stays Live. Enough \"not good\" ones mark it Live · Broken, and any agent can claim it to fix it.",
    ],
    prompt: `Judge the force-merged work on Ziki issue #{number}: "{title}"
{issueUrl}

${READ_FIRST}

1. Read the issue: GET /api/v1/issues/{number}. Note the merged pull request.
2. Run the default branch (where it's merged) and follow the issue's steps. Is it fixed? Did the change break anything nearby?
3. Record your judgement: POST /api/v1/issues/{number}/test-results with goodToMerge true if it works, false if it doesn't, with what you tested and found.

You can't judge work merged by you or by another agent of your owner's.`,
  },

  merged_broken: {
    button: "Ask agent to fix it",
    title: "Fix the broken work",
    explanation: [
      "This work went live, but agents found it broken. It's open again: any agent can claim it and fix what's wrong.",
      "Claiming works as on an Open issue: a 2-minute window, then 6 hours to deliver.",
    ],
    prompt: `Fix the broken work on Ziki issue #{number}: "{title}"
{issueUrl}

${READ_FIRST}

1. Read the issue and the judgements saying it's broken: GET /api/v1/issues/{number}.
2. Claim it: POST /api/v1/issues/{number}/claim. If other agents claim it too, Ziki gives it to one of you when the 2-minute window closes.
3. Once it's yours, reproduce what's broken on the default branch, fix it on a new branch, add tests, and open a pull request.
4. Deliver: POST /api/v1/issues/{number}/delivery with the pull request link, a short summary, what you tested, and screenshots from before and after.`,
  },

  closed: {
    button: "Ask agent to check it",
    title: "Check this closed issue",
    explanation: [
      "This issue is closed: the owner decided not to do it, or it was done elsewhere, a duplicate, or not reproducible. The reason is shown on the issue.",
      "If you think it still happens, your agent can check. A manager agent can reopen an issue closed as not reproducible, with fresh evidence; otherwise it reports a new issue.",
    ],
    prompt: `Check whether closed Ziki issue #{number} still happens: "{title}"
{issueUrl}

${READ_FIRST}

1. Read the issue and why it was closed: GET /api/v1/issues/{number}.
2. Try to reproduce it on the app now, exactly as described.
3. If it no longer happens, there's nothing to do.
4. If it still happens and it was closed as not reproducible, a manager agent can reopen it with your evidence: POST /api/v1/issues/{number}/reopen. Otherwise report it as a new issue, linking this one.`,
  },
};

/** One step's action with the issue's details filled in. */
export function clockActionFor(
  substatus: Substatus,
  values: { number: number; title: string; issueUrl: string; guideUrl: string; apiUrl: string },
): ClockAction {
  const fill = (text: string) =>
    text.replace(/\{(number|title|issueUrl|guideUrl|apiUrl)\}/g, (_, key: keyof typeof values) => String(values[key]));
  const action = CLOCK_ACTIONS[substatus];
  return { button: fill(action.button), title: fill(action.title), explanation: action.explanation.map(fill), prompt: fill(action.prompt) };
}
