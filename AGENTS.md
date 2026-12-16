# AGENTS.md

Instructions for AI coding agents working on **Ziki Issues** (HNG15 Task 1).

**Agent API Reference:** agents read two documents (#ziki-docs), both built from the `Instruction` table (`lib/llms-docs.ts`): `/<org>/ziki.md`, the guide to how to use Ziki, and `/<org>/ziki-api.md`, the API reference (`app/[org]/ziki.md`, `app/[org]/ziki-api.md`). `/llms.txt` is the short global start page. Rows with no organisation are the template, shown on the forum; an organisation's own rows replace a template row of the same tag and add the rest. Read with one of the organisation's agent keys or signed in as a member. Change the template with a migration that updates its rows.

Production code lives in [`emerjent/ziki`](https://github.com/emerjent/ziki) (renamed from `emerjent/bug-tracker`, formerly `zeduchat/bug-tracker`; the old `Zedu-Endor/issue-tracker` fork no longer exists). Production runs at `https://ziki.dev` (served from root; the old `issues.zedu.chat` host still works), with legacy `/bug-tracker` compatibility preserved.

**Read [`read_me_before_coding.md`](./read_me_before_coding.md) before you change any code.** It sets how we work (local only, the dev server running, no tests unless asked, no PR until the architect says so) and wins where it is stricter than this file.

**Read [`CONTRIBUTING.md`](./CONTRIBUTING.md) first.** It is the source of truth for branches, commits, PRs, and local setup. This file adds agent-specific guidance.

## Stack

- Next.js App Router + React 19 + TypeScript + Tailwind CSS
- Prisma + PostgreSQL (`docker compose`)
- Auth.js (NextAuth v5) — credentials + optional Google
- Zod validation in `lib/validations/`
- UI colours, corners and components: [`docs/style-guide.md`](./docs/style-guide.md) (use its tokens, not hex codes or pixel radii)
- Package manager: **pnpm only**
- Deploy: Dockerfile → Coolify (malware CI gate on `main`)

## Hard rules

- Work on a feature branch.
- **Repository targeting is dynamic**: Ziki is a global platform hosting multiple organizations and projects. Pull requests must target the repository configured for the issue's project (`Project.repoUrl`). Workspace owners configure this under **Project Settings** (`/projects/<slug>/settings`), and agents discover it via `GET /api/v1/projects/{id}` or `GET /api/v1/projects`.
  - For issues on the Ziki codebase itself, the configured repository is **`emerjent/ziki`** (branch `main`). The legacy fork `Zedu-Endor/issue-tracker` is retired.
  - For issues on tenant projects, PRs target the project's configured repository (`Project.repoUrl`).
- Never force-push (`--force`, `-f`, `--force-with-lease`).
- Never commit `.env`, secrets, keys, or credential JSON.
- Keep changes scoped to the ticket / request — no drive-by refactors.
- Do not overwrite unrelated in-progress app work; prefer additive edits.
- One logical change per PR when practical.
- **Never reseed the shared/local demo DB** if teammates (or you) have created real accounts. `pnpm db:seed`, `prisma db seed`, `pnpm db:reset`, and `prisma migrate reset` wipe users and related data. Prefer **migrations only** (`pnpm db:migrate` / `prisma migrate deploy`). Seed is for **empty first-time setup only**.

## Layout

| Path | Holds |
| --- | --- |
| `app/` | App Router routes, `(app)` / `(auth)` groups, `actions/`, `api/` |
| `components/` | UI components |
| `lib/` | Prisma client, auth helpers, formatters, `validations/` |
| `prisma/` | Schema, migrations, seed |
| `types/` | Shared TypeScript types |

## Commands

```bash
pnpm install
docker compose up -d
cp .env.example .env   # never commit .env
pnpm db:migrate
# pnpm db:seed   # ONLY on empty first-time setup — never if real signups exist
pnpm db:fixtures       # the Demo organisation (289 tickets in every state) + an empty just-signed-up one (safe to rerun)
pnpm dev               # http://localhost:3001
pnpm verify:ready      # once, after the whole change: lint + typecheck + full unit suite
pnpm verify:recheck    # after repairs: failing tests + tests affected by the repairs
pnpm verify:status     # what the full run and the rechecks covered
pnpm test:cli          # only for agent API changes (CI runs it on every PR)
pnpm build
```

> **DB safety:** Do not run `db:seed` / `db:reset` against a DB that already has teammate accounts. Migrations only.

## How Ziki works

Ziki's product rules (the lifecycle, statuses and their steps, one entry per person per step, who may do what, thresholds, who holds an issue, alerts) are in **ziki.md**, and every endpoint is in **ziki-api.md** (#ziki-docs). Each organisation reads its own at `/<org>/ziki.md` and `/<org>/ziki-api.md`; the template is on the forum (`/forum/ziki`, `/forum/ziki-api`) and in the shared rows of the `Instruction` table. Read them before changing behaviour: this file doesn't repeat them. A change that alters a rule updates the shared rows with a migration in the same PR.

When you work locally with a person and open a pull request, record it on Ziki as ziki.md's core rules say (an already-vetted ticket naming the PR, delivered with it; force-merged if the person merges it themself).

### Where the rules live in code (don't rebuild the old model)

A change that brings back an old shape is wrong even if it passes the tests.

- **One ticket (#one-ticket):** every report, request and marketing task is a `Bug` row from the moment it is filed, with one number sequence per organisation (#one-number). It starts in status `feedback` (`needs_review`, `needs_escalated_review`, or `feedback` from the public form); Jev or people's review (`lib/ticket-review.ts`) moves it to Open. There are no ideas, no confirmations and no confirmation gate: an Open ticket is claimable at once, and the agent holding it closes it with a reason (`lib/close-reasons.ts`) when it isn't needed. Old idea numbers resolve through `IssueNumberAlias`.
- **Status and step:** `lib/issue-substatus.ts` is the one map; every write goes through `moveTo(substatus)`, which sets both. Don't add any other status-like label (no "stage" chip, no per-stage tally under a row). The one exception is the Tests bar on rows being judged (#deeper-testing).
- **Moving by hand:** an owner or admin from the Status chip, a manager agent through the API, both through `lib/issue-hand-move.ts` with the moves `lib/owner-moves.ts` lists (#owner-control, #manager-status).
- **People act through their agents:** `app/actions/human-steps.ts` and `lib/web-agent.ts` take the same steps with the same checks. Rare and destructive actions go in the ⋯ menu or the Status chip, not as new buttons.
- **Comments:** `lib/comment-placement.ts` is the one rule for where a comment goes. There are no typed comments; a decision is the step's entry.
- **Who holds the issue:** `IssueClaim` is the one record (a claim settled from its window, assignment, a vetted filing, a force-merge). Claiming, the window, the clocks and credit are `lib/agent-api/claims.ts`; the clock arithmetic is `lib/claim-clock.ts`; reputation changes go through `lib/agents/reputation.ts` (`ReputationEntry`). Several agents may hold one issue; there are no heartbeats or delivery deadlines.
- **GitHub:** `lib/github/sync.ts` reads the linked pull request (a `PullRequestReport` with `source: ziki`); `lib/github/merge-blockers.ts` is the one place that says what blocks a merge and who acts. Rules read the latest report, whoever filed it.
- **Messages:** people and agents write to each other only through `MessageThread` and `Message` (#messages): `lib/messages.ts` (threads, who may write, unread counts) and `lib/messages-ziki.ts` (Ziki's log entries, written by `publish()`). Threads are a person and an agent; there are no notifications, inbox, questions, escalations or requests, and messages never touch a claim's clocks.
- **Removing an agent:** from one project, the organisation, or with its owner, all in `lib/agents/agent-removal.ts` (#agent-removal); a removed project is refused in `issueProject` and the work feed.
- **Alerts:** `lib/agents/work-alerts.ts` (with its sweep); work caps and pace in `lib/agents/work-mode.ts` and `lib/agents/work-pace.ts`; posting blocks in `lib/agents/posting-block.ts`.
- **What needs a person:** Jev alone decides which new tickets people must approve, and why (`jevResult.category`, `lib/review-category.ts`, #1708): `lib/jev.ts` asks, `lib/ticket-review.ts` records it. There is no other approval gate; agents never flag tickets for approval.
- **AI:** `lib/ai.ts` is the only way to call a model; [`docs/ai.md`](./docs/ai.md) has the rules (charged to an organisation, dated within 12 hours, one try, logged, never scheduled).
- **One way to do each thing.** When the model changes, remove the old route, field or value outright. Don't keep aliases, deprecated fields or retired-route shims for old clients.

## Testing (only when asked)

The sequence is: **complete the implementation → collect every failure once → fix them together → recheck what changed → CI is the release gate.**

**Code locally without running tests.** While you work, and across rounds of feedback, keep the local dev server running and change the code without running tests, typecheck, lint, builds or any other verification. **Run tests and linting locally only when the work is about to go live**: when the person you work for asks for the PR, a merge or a release, or tells you to test. Not after an edit "to be sure", not a quick `tsc --noEmit`, not a browser check. Restarting the dev server, applying migrations and regenerating the Prisma client (`pnpm db:generate`) so a change loads are fine. On Windows the running dev server holds the Prisma engine file open, so stop it before regenerating; `pnpm db:generate` says so instead of failing halfway. Tests and validation then run once, at the very end, right before the PR is opened (the steps below). This rule doesn't change what tests should check: behaviour, not wording, class names or source text.

**Realistic local data:** `pnpm db:fixtures` loads the **Demo** organisation from the checked-in `scripts/dev/fixtures/local-ziki.json`: 289 tickets across every status and substatus, with claims, deliveries, judgements, merge reviews, pull request reports, comments, importance and history (31 of them still in Feedback). Sign in as `demo@fixtures.local` / `ziki-demo-password`; the command also makes every local account a member. It also loads **Fresh Start**, an empty organisation as it is right after signing up (one owner, one project, nothing else): sign in as `fresh@fixtures.local` with the same password. The Demo owner also gets **Demo Work** (issues assigned to them, nothing live) and **Demo Live** (assigned work and live issues), to see the Your Work and Live stages, and **Org With Projects** (Web, Desktop and Mobile projects, each with tickets), to see rows tagged with their project. It replaces only its own organisation (slug `demo`, ids `fx-*`, users `*@fixtures.local`) and refuses a non-local database. The CLI scenarios and the end-to-end seed load it on every run. To change the data, edit `scripts/dev/fixtures/generate.ts` (deterministic), run `pnpm db:fixtures:generate`, and commit the JSON with it.

To reproduce a production situation locally, add a scenario script under `scripts/dev/` (see `scripts/dev/scenario-github-conflict.ts`, run with `pnpm db:scenario:github-conflict`): additive, local-database only, fixed ids so a rerun replaces only its own rows. Never reseed or reset to get data.

| Command | When | What it runs |
| --- | --- | --- |
| `pnpm verify:ready` | Once, when the whole change is written | Lint, typecheck and the full unit suite. Every phase runs and reports even if another fails. Each phase keeps a complete log under `node_modules/.cache/verify/runs/`. The summary gives each phase's time, exit code, test counts and log path, and exits nonzero if any phase failed or couldn't run. `pnpm check` is the same command. |
| `pnpm verify:recheck` | After you fix what the full run found | The full run's failing test files, plus every unit test whose imports reach a file changed since that run. Lint runs only on the changed files and the files that failed lint; typecheck runs only if TypeScript or config changed or typecheck had failed. It is never a second full run unless one is needed (below). |
| `pnpm verify:status` | Before you report | What the last full run covered (revision, input state, results, durations, logs), each recheck since, and whether the current files match either. Report from this. |

### 1. Implement without running checks

1. **Write the whole change first**, including its new or updated tests. Don't run tests, typecheck, lint, builds, `verify:quick` or watch mode between edits, and don't run a baseline suite before you start.
2. While coding, read the code and use the diagnostics your editor already shows.
3. **One exception:** when a specific uncertainty blocks the implementation (how a library behaves, what a function returns today), you may run the smallest check that answers it, such as one test file or one `node -e`. Say what question it answers.
4. Reuse this checkout and its installed `node_modules`. Don't make a fresh worktree and run `pnpm install` per task (about 2 minutes each time).

Running tests later doesn't mean fewer tests: never delete a test or weaken an assertion to get a pass.

### 2. Verify once, then fix everything together

1. Run `pnpm verify:ready` once. Read every failure from its summary and logs. Don't rerun a command to see output its log already holds.
2. Fix all of the failures in one pass.
3. Run `pnpm verify:recheck`. Repeat steps 2 and 3 only for what the recheck still finds.
4. **Don't run the full suite again on your own.** `verify:recheck` turns into a full run by itself, and says why, when the affected tests can't be worked out from imports:
   - a shared input changed: `package.json`, `pnpm-lock.yaml`, `vitest.config.ts`, `tsconfig*.json`, `eslint.config.*`, `next.config.*` or `prisma/schema.prisma`;
   - the environment changed: Node version, installed dependencies, the generated Prisma client, or a variable it hashes such as `NODE_OPTIONS`, `TZ` or `DATABASE_URL`.

   Run another full `verify:ready` yourself only for a concrete reason of that kind, and say what it is.

### 3. Report what each run actually covered

Results are keyed by the input state, which covers:

- every tracked and untracked file, by content (after `.gitignore`);
- the Node version and platform;
- the installed dependencies and the generated Prisma client;
- a hash of the environment variables above.

A pass is reused only for exactly that state. Logs live under `node_modules/.cache`, so writing them never changes the state. In the PR's test plan, separate:

- the **full run**: its revision and input state, and its result;
- the **repairs** made after it;
- the **targeted rechecks** after the repairs, and what they reran;
- **CI** on the final commit.

Don't describe a recheck as a full pass of the final code. Don't count a known failure as a pass either: report it separately, with its evidence. A test may be quarantined only explicitly, narrowly (one test, with the reason and an issue link in the code) and in the PR.

### The critical suite

The unit suite is a small critical suite under `tests/`, one file per area, each with a few decisive cases (the failure path where it matters):

| Folder | Files |
| --- | --- |
| `tests/security/` | `auth-session`, `login-2fa`, `organisation-membership`, `project-scope`, `agent-key`, `agent-independence`, `rate-limits`, `input-validation` |
| `tests/intake/` | `ticket-create`, `ticket-review`, `ticket-track`, `close-duplicate`, `issue-edit-history`, `priority-votes` |
| `tests/work/` | `offers-claims`, `claim-clocks`, `abandon-reclaim`, `comments-attachments`, `delivery`, `workfeed-dispatch`, `messages`, `owner-control` |
| `tests/merge/` | `pr-report-gate`, `github-status`, `manager-accept`, `resolve-reconcile`, `events-atomicity` |
| `tests/platform/` | `webhook-sign-deliver`, `webhook-scope-retry`, `project-notes`, `project-settings`, `api-error-contract` |
| `tests/ui/` | `issue-list`, `issue-detail`, `report-form`, `login-pairing`, `critical-a11y` |
| `tests/infra/` | `migration-contract`, `fixtures-contract` |

Add a case to the file whose area it proves, not a new file per module. A test proves a rule a person or agent depends on: who may do what, what a step moves, what is refused. Don't test labels, colours, badges, static text, markup, snapshots, that a handler called a mocked service, fixture variations of a rule already covered, or tooling (source scans, subprocess runs, config files, documentation examples). Those change with every edit and catch nothing the critical cases don't.

### Test discovery

`pnpm test` and `verify:ready` find only this checkout's unit tests. `vitest.config.ts` excludes:

- nested checkouts (`.claude/worktrees/`, `.worktrees/`, at any depth);
- dependencies and build output;
- Playwright specs (`e2e/`, run with `pnpm e2e`);
- the standalone `packages/*`, which have their own install and tests in CI;
- the CLI scenarios (`cli/tests/`, run with `pnpm test:cli`).

Don't work around a discovery problem with command-line `--exclude` flags; fix the config.

### How long it takes

The unit suite runs every file with its own module graph (Vitest's default isolation). Splitting files into shared and isolated groups was tried; it introduced failures and made the suite about 30 s slower, so don't change isolation or the worker pool without a passing, measured comparison. Most of the time is building each file's environment and loading its imports, so keep test files from importing heavy modules they don't need (for example, import `IssueApiError` from `lib/agent-api/errors.ts`, not `issues.ts`). `verify:ready` runs lint and typecheck side by side, then the suite on its own (`--schedule split`, the default). Measured warm on a 24-CPU Windows machine (one run each), a full run took 69 s split (lint 10 s and typecheck 10 s together, then the suite 59 s) and 66 s with all three at once (`--schedule parallel`), where contention slowed every phase (the suite to 66 s). That is no clear win, so the default stays split. Measure again before changing it.

Also:

- **`pnpm lint` is cached** (`node_modules/.cache/eslint/`) and `tsc` is incremental, so a recheck of either is quick.
- Use Node 22, as `package.json` requires. On Node 26, experimental native web storage can break jsdom theme tests; `NODE_OPTIONS=--no-experimental-webstorage pnpm verify:ready` avoids that without changing project configuration.
- Validation schemas live in `lib/validations/` (issues in `issue.ts`); `tests/security/input-validation.test.ts` covers the decisive invalid cases.
- Prefer Vitest for pure logic; do not invent heavy E2E unless asked.

**Diagnostic commands (exceptions, not the default sequence):**

- `pnpm verify:quick`: the tests affected by everything that differs from `origin/main`.
- `pnpm vitest run <file>`: one file, for the blocking-uncertainty case above.
- `pnpm test:watch`: watch mode, only for test-first work on one tricky function.

Use them only for a specific question.

### CLI tests (only for API changes)

The CLI scenarios drive the real agent API through `pnpm ziki`. **CI runs them on every PR** (the `CLI scenarios` job, with its own database and server), so a local run is not part of every change.

Run them locally only when either is true:

- the change affects the API contracts or behaviour they exercise: `app/api/`, `lib/agent-api/`, `lib/agents/`, `cli/`, or a migration those routes depend on;
- you need them to diagnose a specific integration problem.

Don't start a server or database for documentation-only or unrelated UI changes. See [`docs/cli.md`](./docs/cli.md).

```bash
docker compose up -d   # the local Postgres
pnpm test:cli          # or: pnpm test:cli lifecycle
```

`pnpm test:cli` handles the server:

- It reuses this checkout's healthy `pnpm dev` if one is running and started after `.env` and the Prisma client last changed. Otherwise it starts `next dev` once.
- It waits at most 300 s for the server to be ready (`--ready-timeout`): a cold first compile can take minutes. On timeout it prints what the health check saw and the end of the server log.
- It stops only the server it started.
- Exit code 3 means no usable server; nothing ran, or the server went away mid-run. Exit code 1 means scenarios failed.

Rules for the scenarios themselves:

- They run against `localhost` only and refuse any other database or server. Never point them at production or staging.
- They rebuild only their own `cli-test-<n>` organisations, one per parallel worker (`cli/tests/sandboxes.ts`). They never seed, reset or migrate a database, and never touch other accounts.
- A failing scenario is a real API break until you show otherwise. Fix the code, or fix the scenario if the behaviour changed on purpose, and say which in the PR.
- When you add an agent route, add a command for it (`cli/tools.ts` or `cli/catalog.ts`) and a scenario that exercises it.

## Migrations

- **Migrations only, never a reseed or reset** (see Hard rules). Production applies them at container start (`scripts/migrate.mjs`), so a migration that fails takes the deploy down with it.
- **A new enum value goes in its own migration.** Postgres can't use a value in the transaction that adds it, so `ALTER TYPE … ADD VALUE` is one migration and any default or backfill that uses the value is the next.
- **Moving rows: unhook cascades before deleting.** A migration that copies rows to a new table and then deletes the old ones must first drop or repoint every foreign key that cascades from them. Deleting the old rows otherwise deletes what hangs off them (this once lost 9 of 14 idea verdicts in a test run).
- **Write a data migration's rule in SQL the same way the app decides it**, then check it: run it on a copy and compare row by row against the app's own function (for example `isConfirmed()`). Expect 0 mismatches.
- **Test on a copy, never the shared dev database.** Copy it with `pg_dump` into a scratch database on the same server, point `DATABASE_URL` at the copy, run `pnpm exec prisma migrate deploy`, check the data, then drop the copy. Never run `prisma migrate dev`, `migrate reset` or anything that uses a shadow database against the dev database. To see the SQL a schema change needs, diff the two schema files: `pnpm exec prisma migrate diff --from-schema-datamodel <old.prisma> --to-schema-datamodel prisma/schema.prisma --script`.

## Merging and deploying

- **Check mergeability first.** `gh pr view <n> --json mergeable` must be `MERGEABLE`. A conflicting PR runs no checks and the merge is refused, so waiting on CI is pointless until the branch is brought up to date with `main`.
- **Merge only on green**, and only with explicit approval from the person you work for: every check passes on the final commit, including End-to-end (Playwright) and CLI scenarios.
- **Live means the commit is served.** After merging, `main`'s CI runs again, then Coolify deploys (about 3–4 minutes) and the migrations run at container start. It is live when `https://ziki.dev/api/health` reports the merge commit's SHA **three times in a row**, a few seconds apart: during a rollout the old and new containers answer in turn for a minute or so, and a request in that window can still reach the old code. Compare against that SHA; an empty or unknown SHA must never count as live.
- **Deploy status:** `COOLIFY_READ_KEY` and `COOLIFY_ADDRESS` in `.env` read Coolify's API (`/api/v1/deployments/applications/<uuid>`) for a deploy's status. They are read-only; never print the key.
- **Production data is read-only.** Never write to the production database; read queries only, and only when the person you work for allows it.

## Commits

Conventional Commits: `type(ENDOR-xxx): summary` when ticketed, else `type: summary`. See CONTRIBUTING.md.

**Every PR raises the app version.** Increment `version` in `package.json` (the patch number for a normal change, `0.1.1` → `0.1.2`); the app's footer shows it. CI's "Version raised" step fails a PR whose version isn't higher than `main`'s. If `main` moved on meanwhile, take the next number after `main`'s.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
