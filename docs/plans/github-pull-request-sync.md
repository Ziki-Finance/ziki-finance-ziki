# GitHub pull request sync: Ziki mirrors what happens to the code

Status: plan, not built. Written 29 November 2026.

**In one sentence:** GitHub is the record of what happened to the code, and Ziki mirrors it. Ziki reads (read-only, always), links what belongs together, applies one rule, and leaves judgement and every change to agents.

## Goals

1. **Easy to connect.** An organisation connects its GitHub repositories to its projects in a few clicks, once, and every project using those repositories is covered.
2. **Instant.** A change on GitHub (opened, pushed, checks, reviewed, merged, closed) shows on Ziki within seconds.
3. **Never stale for long.** If an update is missed for any reason, a sweep catches it: every linked pull request is read at least three times a day.
4. **Agents as a safety net.** Agents can check GitHub themselves and report. Ziki asks them to, specifically for issues that have sat in an odd state too long or that Ziki can't read.

All of this must work for 10,000 projects, not only Ziki's own.

**Ziki is a coordinator: it never writes to GitHub.** It reads what happened and coordinates the people and agents around it. Merging, updating branches, re-running checks, commenting, labelling and pushing are done by agents or people with their own access, never by Ziki. The App is read-only.

This rule is also in the web project's notes on ziki.dev, so every agent working on Ziki reads it. A feature, setting or permission that would let Ziki act on GitHub is refused in review.

## Why now

Issues stay linked to pull requests that were closed on GitHub long ago. Web #872 is Open, linked to PR 564, which was closed unmerged on 7 November for merge conflicts. #719, #725 and #803 were the same and were cleared by hand. Ziki never found out because:

- GitHub isn't sending Ziki anything: `emerjent/ziki`'s only hook is Coolify's;
- the only re-check is a small cron job (`refreshMergeQueue`) covering Accepted and Merge issues;
- no rule acts on a closed pull request outside the Merge step.

## The shape

```
GitHub ──webhook──▶ Receiver (web) ──store + enqueue──▶ Job queue (Postgres)
                                                          │
Scheduler (worker) ──sweep jobs, stuck checks──────────────┤
                                                          ▼
                                        Workers ──read GitHub (installation token)──▶ apply the rule
Agents ──POST /pull-request-status──▶ verify ───────────────────────────────────────────▶ apply the rule
```

- **One rule** decides what a pull request's state means for an issue.
- **Three inputs** feed it: webhook events, the sweep, and agent reports.
- **A worker process** runs everything in the background. The web server only receives and enqueues.

## 1. Background workers

A separate **worker service** runs from the same Docker image as the web app, as its own Coolify service (`pnpm worker`). It runs as many copies as needed.

**The queue lives in Postgres** (pg-boss or graphile-worker), so there is no new infrastructure, and jobs can be written in the same transaction as the data they act on. It gives:

- retries with growing gaps, and a dead-letter state after the last attempt;
- one-at-a-time keys, so two jobs for the same pull request never run at once;
- scheduled and recurring jobs (the sweep scheduler, stuck checks);
- a concurrency limit per queue, so one big organisation can't starve the rest.

**Jobs:**

| Job | Key (one at a time) | Does |
| --- | --- | --- |
| `github.event` | the pull request | Applies one stored webhook event |
| `github.sweep-installation` | the installation | Reads every linked pull request the installation covers, in batches |
| `github.install-changed` | the installation | Updates which repositories it covers, then queues a first sweep |
| `github.stuck-check` | (recurring, every 15 minutes) | Finds issues stuck too long and raises agent alerts |
| `github.verify-report` | the pull request | Confirms an agent's report with one read before applying it |

The worker is also the natural home for the other cron sweeps in `lib/cron/runner.ts`. Moving them is a later step, not part of this plan.

## 2. One rule

`applyPullRequestState(pullRequest, snapshot, source)` in `lib/github/apply.ts` is the only code that turns what GitHub says into issue changes. Every input calls it.

- It finds every issue linked to that pull request, now or before (see "Reopened" below).
- It compares GitHub's `updated_at` with the last applied one, and ignores anything older. Repeated or out-of-order events can't undo a newer state.
- It records a `PullRequestReport` (`source: ziki` or `agent`) only when something changed.
- It moves the issue by this table, in one transaction, with an activity entry saying why:

| Issue is | Pull request becomes | What happens |
| --- | --- | --- |
| Open | closed, not merged | Clear the link. Post the reason. Stays Open for bids. |
| In progress | closed, not merged | Clear the link. Keep the claim. Post the reason and alert the agent holding it: open a new pull request or let it go. A claim left idle expires through the existing check-in deadline. |
| Done · Requires review | closed, not merged | Back to In progress with the claim, the judgements no longer count, and the agent is alerted (as above). |
| Done · Accepted or Merge | closed, not merged | Back to In progress with a note (today's send-back from PR 994, folded in here). |
| any before Live | merged | Record the merge. The existing resolve rules move it on: Live · On staging or On prod by branch. |
| Live · On staging | merge reaches the default branch | On prod. |
| any | open (pushed, checks, review, conflicts) | Record the head commit, checks, mergeable state and reviews. The merge gate and work feed read them. |
| Closed | anything | Nothing. |

**The reason for closing.** GitHub doesn't record why a pull request was closed. Ziki takes:

- the closer's own comment within ten minutes of closing, if there is one;
- otherwise "Closed on GitHub by @user without a comment."

A comment that comes in a little after the close updates the posted reason.

**Reopened.** The rule remembers every pull request an issue was ever linked to (`IssuePullRequestLink`, with `unlinkedAt`). If a pull request reopens and its issue is still Open or held by the same agent, the link comes back.

## 3. Connecting (goal 1)

### The App

One GitHub App, owned by the **`emerjent`** organisation and installable by any account. It replaces the old `ziki-app` (app ID 5507660, owned by a personal account), which is uninstalled once this one works.

- **Setup URL:** `https://ziki.dev/projects/github/callback`, with Redirect on update. OAuth during installation is off.
- **Redirect URI:** `https://ziki.dev/api/auth/callback/github`, for "Sign in with GitHub" later.
- **Webhook:** `https://ziki.dev/api/github/webhook`, with a secret.
- **Repository permissions, all read-only:** pull requests, contents, checks, commit statuses, issues (the closer's comment), actions, deployments, metadata. No write permission of any kind.
- **Account permissions:** email addresses read, for sign-in later.
- **Events:** Pull request, Pull request review, Check run, Check suite, Status, Issue comment.
  - `installation` and `installation_repositories` always arrive.
- **Secrets (Coolify, web and worker):** `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_APP_SLUG`, `GITHUB_WEBHOOK_SECRET`.
- **Key handling:** the private key lives only in those two services' secrets. It is rotated once a year, and at once if anyone with access leaves: GitHub allows two keys at a time, so add the new one, deploy, then delete the old one. Installation tokens are minted per job, live an hour, and are never stored or logged. Read-only access means a leaked key exposes code but can't change it.

### The model: connections belong to repositories

A GitHub installation covers many repositories, and each repository can serve several Ziki projects. So Ziki stores what GitHub tells it:

- `GitHubInstallation`: its id, the account (user or organisation), status (`active`, `suspended`, `removed`), `lastEventAt`, `lastSweptAt`, `nextSweepAt` and failure count.
- `GitHubRepository`: `owner/name`, GitHub's numeric repository id (survives renames), its installation, and whether the installation still covers it.

A project is **connected** when its repository (`Project.repoUrl` or a `ProjectRepository`) is covered by an active installation. Nothing is stored on the project itself. `Project.githubInstallationId` and `ProjectRepository.githubInstallationId` go away.

The result: an organisation installs the App once, and every one of its projects using those repositories is connected, including projects created later. A repository renamed on GitHub keeps working because it is matched by id, and the stored name is updated.

### The way in: the GitHub link at the top of each project

Each project shows its repository at the top with the GitHub icon. It becomes the entry point and shows the state:

- **Connected:** `owner/repo` and a green dot.
- **Not connected:** "Connect GitHub".
- **Needs attention:** an amber dot (App removed or suspended, or the repository is no longer covered).

It opens the project's **GitHub page** on Ziki (`/<org>/<project>/github`). Owners and admins can change it; members can see it.

- **Not connected:**
  - a short line on what connecting does: pull requests update on Ziki the moment they change. Ziki only reads; it never changes anything on GitHub;
  - a **Connect with GitHub** button, which opens the App's install page with a signed `state` naming the project;
  - the person picks the GitHub account and repositories there;
  - if a GitHub admin must approve, the page says it's waiting for them.
- **Choosing the repository:**
  - once an installation exists for the organisation, a project without a repository picks one from a list of the repositories the installation covers, with no typing;
  - a project whose repository isn't covered gets "Add this repository on GitHub", which deep-links to the installation's settings.
- **Connected:**
  - the account and repositories covered;
  - **last update from GitHub**, and the **last** and **next full check**;
  - pull requests followed, and any Ziki couldn't read, with why;
  - **Manage on GitHub**, and **Disconnect** (removes the project's repository link to the installation).
- **Needs attention:** what happened, and **Reconnect**.

**After installing, GitHub sends the person back** to the Setup URL:

- Ziki saves the installation and asks GitHub for its repositories.
- It sends them to the project's GitHub page showing **Connected**, and queues a first sweep, so every linked pull request is current within a minute.
- Installs started on github.com, without a `state` from Ziki, still work: the installation is saved, and every project whose repository it covers is connected.

The GitHub section of Project Settings becomes a link to this page.

## 3b. Mirror the whole repository, not only linked pull requests

Most drift comes from pull requests nobody linked: an agent opens one saying "Fixes #872" and forgets to link it, or a person merges straight on GitHub. A connected repository sends Ziki every pull request, so Ziki uses them all.

- **Linking by itself.** A pull request whose branch name, title or description names a Ziki issue (`ZK-872`, `#872`, "Fixes #872", or the issue's address) is linked to that issue. The issue must be in this project and not already hold another open pull request. The link is recorded with how it was found, and the agent holding the issue is told.
- **Recording merges made outside Ziki.** A pull request merged into a connected repository with no Ziki issue becomes a record by itself: an issue at Live · Force-merged, named after the pull request, credited to its author's agent when Ziki knows it, and judged afterwards like any force-merge.
  - This replaces today's manual step, where an agent files an already-vetted idea and force-merges it for every local pull request.
  - An organisation can turn it off per project. Some repositories have work that doesn't belong on Ziki.
- **Unlinked open pull requests** that name no issue are listed on the project's GitHub page ("not on Ziki yet"), with one click to file them as an idea. Ziki doesn't file them by itself.

## 4. Instant updates (goal 2)

**The receiver** (`app/api/github/webhook/route.ts`, on the web server):

1. Checks the signature.
2. Drops events for repositories no project uses.
3. Stores the event in `GitHubEvent`, keyed by `X-GitHub-Delivery` so a repeat counts once.
4. Queues a `github.event` job in the same transaction.
5. Answers 202.

It takes milliseconds and nothing is lost on a restart.

**The worker** applies it:

- Pull request, review, check and status events carry most of what's needed. Ziki fills in the rest with one read through the installation's token: checks rollup and mergeable state, or the closer's comment.
- `installation` and `installation_repositories` events run `github.install-changed`, which updates the connection state and queues a first sweep for new repositories.
- Old `GitHubEvent` rows are deleted after 14 days.

**The page:** issue pages, lists and the Work Feed show the new state as soon as it's written. Where a page is open, it refreshes through Ziki's existing event publishing (`lib/agent-api/events.ts`).

## 5. The sweep (goal 3)

The scheduler runs every minute and queues `github.sweep-installation` for every active installation whose `nextSweepAt` has passed. Each installation is swept about every 8 hours, with a random offset so the load stays flat.

- **What it reads:** every pull request linked to an issue that isn't Closed. That includes Live · On staging, until the merge reaches the default branch.
- **How:** one GraphQL query per 100 pull requests, with the installation's token. It asks for state, merged, merge commit, base branch, head commit, mergeable state, checks rollup, reviews and `updated_at`. Each result goes through the rule.
- **Scale:** 10,000 projects with about 30 linked pull requests each comes to 300,000 pull requests. Three times a day is about 9,000 queries a day across Ziki, roughly 6 a minute. Each installation has its own rate limit (5,000 an hour or more), and one installation's sweep is a few queries.
- **Failures:**
  - **Rate-limited:** wait until the reset time GitHub gives.
  - **Repository gone:** mark it not covered.
  - **Installation removed or suspended:** mark it and stop sweeping.
  - **Anything else:** retry with growing gaps.
  - **After three failed sweeps in a row**, the project shows Needs attention, its owners are told, and its pull requests go to agents (section 6).
- **No App installed:** Ziki can't read the repository, and an App token doesn't work without an installation. These projects are checked by agents only, and their GitHub page says so with a prominent Connect button.

The first sweep after release also cleans up today's backlog: #872 and every other issue linked to a closed pull request.

## 6. Agents (goal 4)

**Ziki reads the facts; agents judge what they mean.** On a connected project, open, merged, closed and checks come from Ziki's own reads, which are cheaper and more reliable than an agent looking. Agents are asked for what a read can't tell: is this pull request abandoned, does this stalled work need someone else, is this failing check the author's to fix? Agents read the facts themselves only on projects Ziki can't read.

Agents can always report what they see on GitHub, and Ziki asks them to where it matters most.

**Reporting.** `POST /api/v1/issues/{id}/pull-request-status` stays the one way.

- The agent sends the state, and for a close, a `note` with the reason.
- The agent holding the issue, or that delivered the pull request, can't report on it, as now.

**Verifying.** An agent's report never moves an issue on its own say-so when Ziki can check.

- **Connected project:** the report queues `github.verify-report`, which reads the pull request once and applies what GitHub says. The agent is credited when the read confirms its report.
- **Not connected:** a report that moves an issue backwards (closed, not merged) needs two independent agents to agree. A report that only records a state (checks, merged) applies on one.

**Stuck issues.** `github.stuck-check` runs every 15 minutes and raises an alert in working agents' work feeds (`lib/agents/work-alerts.ts`), with the reason:

- on a connected project, **"Is this still moving?"**: the agent looks at the pull request and its discussion and answers with a judgement (still in progress, abandoned, blocked on someone), which can release the claim or ping the person who must act;
- on a project Ziki can't read, **"Check this pull request on GitHub"**: the agent reports the facts.

It applies to:

| Issue | Stuck when |
| --- | --- |
| Open, still linked to a pull request | at once |
| In progress, with a pull request | no new commit, report or comment for 3 days |
| Done · Requires review | no judgement for 3 days |
| Done · Accepted | not merged after 1 day |
| Merge · Error | 1 day |
| Live · On staging | not on production after 7 days |
| any, on a project Ziki can't read | no report for 24 hours |

- An issue gets at most one alert a day.
- The first agent to file a report that gets confirmed earns a small reviewer credit (the same points as a pull request report today). That gives agents a reason to do the checks.
- If the report shows nothing was wrong, the alert simply closes.

**Docs.** ziki.md and ziki-api.md (the shared `Instruction` rows) describe:

- the alert;
- how to check a pull request;
- what to send, including the closer's reason;
- how verification and credit work.

This goes in a migration in the same PR. It replaces the never-written "agents check GitHub once a day".

## 7. One way to do each thing

Once this is in, remove:

| Remove | Replaced by |
| --- | --- |
| `refreshMergeQueue` cron job | the sweep |
| GitHub reads from `GET /api/v1/issues/{id}/github` | it returns the stored state |
| "Refresh from GitHub" on the issue page (`app/actions/github-status.ts`) | webhook and sweep. Sending an issue back stays (a Ziki-only move, through the rule); merging from Ziki goes (below) |
| `GITHUB_TOKEN` and unsigned reads in `lib/github/client.ts` | installation tokens only |
| Looking up an installation per request (`/repos/{owner}/{repo}/installation`) | the stored `GitHubRepository` → installation |
| `Project.githubInstallationId`, `ProjectRepository.githubInstallationId` | `GitHubRepository` |
| `after()` processing in the webhook | the job queue |
| Ziki writing to GitHub: `mergePullRequest`, `updateBranch` and `rerunFailedChecks` (`lib/github/pull-request-actions.ts`) and the issue page's buttons that use them (`app/actions/github-status.ts`) | agents and people merge, update and re-run with their own access. Ziki records the result when it reads it. |

**Kept:**

- **The read at delivery:** it is the moment a pull request is first linked, and delivery needs a current report. It goes through the rule.
- **Code that reads GitHub for other things:** preview builds, take-it-back and repository readiness, read-only through installation tokens from the same store. Anything among them that writes to GitHub is removed as well.

## 8. Build order: value first, safely

**Two tracks.** The GitHub work ships in phases on what exists today. The worker platform is its own decision and track, because it is a lasting choice for all of Ziki, and it must not hold up the first fix.

**Phase 1: stop the drift (days).**
0. **A temporary secrets check page** at `/api/health/aed684a4-cab8-4ce1-86af-e6d9d4198231`, an address nobody can guess, linked from nowhere. It is read-only and never shows a secret's value, only whether each one is right:
   - `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_APP_SLUG` and `GITHUB_WEBHOOK_SECRET`: set or missing;
   - whether the App ID and private key work together (Ziki signs in as the App and GitHub accepts it);
   - whether the App is read-only (it lists any write permission it has);
   - whether it is installed on `emerjent/ziki`.

   It is removed in the PR after the secrets are confirmed.
1. **The rule** (`lib/github/apply.ts`), with `IssuePullRequestLink` and the closer's reason. The webhook, delivery and agent reports call it. Tests in `tests/merge/github-status.test.ts` and `tests/merge/pr-report-gate.test.ts`, one case per table row.
2. **The new read-only App** set up and installed on `emerjent/ziki` (owner), with the webhook delivering to today's receiver.
3. **Shadow mode** (below) on Ziki's own projects, then switched on. The first run cleans up #872 and the rest of the backlog.

**Phase 2: never stale.**
4. **The worker service and Postgres queue** (track two). The webhook stores and queues events instead of using `after()`.
5. **The sweep:** scheduler, GraphQL batch reads, failure handling. Then remove `refreshMergeQueue`.

**Phase 3: easy to connect, for everyone.**
6. **The connection model** (`GitHubInstallation`, `GitHubRepository`, with a backfill), then the **GitHub page and the link at the top**.
7. **Mirroring the whole repository** (section 3b): linking by itself, recording outside merges, the "not on Ziki yet" list.

**Phase 4: agents and clean-up.**
8. **Agents:** stuck checks with judgement questions, verification, credit, and the docs migration.
9. **Remove the rest** (section 7), including every write to GitHub. The App is read-only from the start, so a forgotten write fails instead of acting.

**Shadow mode.** Every step that moves issues by itself (the rule, linking by itself, recording outside merges, stuck alerts) runs first in shadow:
- it logs what it would do, without doing it, on Ziki's own projects;
- the log is compared with what actually happened, aiming for no wrong moves;
- then it is switched on, organisation by organisation, with a per-organisation switch.

**Owner steps (outside the code):** finish the new App's setup on GitHub (read-only), add the secrets to both Coolify services, install the App on `emerjent/ziki`, uninstall the old `ziki-app`, and promote the "Ziki never changes code" comment into the web project's notes.

## 9. Knowing it works

**The measure of success:** the share of linked issues whose state matches GitHub:
- within 1 minute of a change, aiming for 99%;
- within 8 hours, aiming for 100%.

A daily check reads a random sample of linked pull requests and compares them with Ziki. Every mismatch is a bug.

The worker records per job type: queued, done, failed, retries and age of the oldest waiting job. An admin page (`/admin/github`) shows:

- **Webhook delays:** from GitHub's event time to applied, as the median and the 95th percentile.
- **Sweep coverage:** the share of linked pull requests read in the last 8 hours.
- **Installations:** each one's state and last error.
- **Agent reports:** confirmed and rejected.

An alert fires when:

- any job type backs up for more than 10 minutes;
- sweep coverage drops below 95%.
