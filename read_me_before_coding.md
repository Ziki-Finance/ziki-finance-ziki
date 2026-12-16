# Read me before coding

Read this before you change any code in this repository. It is short on purpose. Where it is stricter than AGENTS.md or CONTRIBUTING.md, this file wins.

## How we work

- **Code on local only.** Make every change in the local checkout, against the local database, with the local dev server running (`pnpm dev`). Keep it running while you work, and restart it after migrations or a Prisma client regeneration so the change loads. Look at the result in the running app.
- **Don't run tests unless asked.** No unit tests, typecheck, lint, builds or CLI scenarios after an edit, "to be sure" or between rounds of feedback. Run them only when the architect asks for tests, or asks to go live. Then run the full set once, fix every failure together, and recheck (AGENTS.md, Testing).
- **Don't suggest a pull request, push or merge until the architect explicitly says so.** Commit locally as you go. Don't offer "shall I open a PR?" at the end of a change. When the architect asks to go live, open the PR, get CI green and merge only on their word.
- **Pull before you start.** Begin from an up-to-date `main` and a clean working tree. If something local is left over, ask before keeping or discarding it.

## Understand the model before you build

- **Confirm what a word means in the architect's model before you build on it.** "Discard", "edit", "version" and "approve" each have more than one reasonable reading, and building the wrong one wastes a round. When a request could change the data model (what is kept, what is immutable, what is one thing versus many), say back in one line what you will build, then build it.
- **One way to do each thing.** When you remove or replace a feature, also remove what only it used: its actions, routes, components and tests. Don't leave a second path that does the same job.
- **One name for each concept, and a different name for each different concept.** The same word often means unrelated things in this codebase. "Approve" alone has meant verifying a ticket, accepting delivered work, confirming live work, approving a plan, letting a paired agent in, letting an agent join a cluster and deciding a correction. Before renaming, list every place the word appears and sort each one by meaning. Rename only the concept you were asked about, and check the diff for hits on the others.

## AI calls

Read [`docs/ai.md`](./docs/ai.md) before you add or change anything that calls an AI model. In short: every call goes through `lib/ai.ts`, is charged to an organisation, carries the time the person or agent asked (refused after 12 hours), is tried once with no retry, and is written to the AI usage log. Nothing scheduled ever calls AI, and Ziki never does work by itself.

## Changing names or behaviour agents see

Agents and webhook consumers read the API, the CLI, event types, payload fields and the agent docs. A change to any of them is a change to all of them, made together:

- **Code:** routes, CLI commands (`cli/tools.ts`, `cli/catalog.ts`), event types, JSON fields and error codes.
- **Stored data:** a migration moves rows that hold the old names to the new ones: past events, webhook subscriptions, audit rows, activity metadata and enum values. Leave words people wrote themselves (notes, reasons, comments) as they are.
- **Agent docs:** `ziki.md` and `ziki-api.md` are built from the `Instruction` table, so they change only through a migration that updates the template rows. A feature isn't ready to go live until those docs describe it. Write the docs migration as exact phrase replacements, and check each phrase matches exactly one row before applying it.
- **No aliases for old names** unless the architect asks for them. Say in the PR that it breaks connected agents.
- **Search the whole repository, not just what typecheck covers.** `scripts/` (dev fixtures and their generated JSON), `cli/tests`, `e2e`, `docs/` and SQL in strings aren't type-checked. A missed name there shows up only when the CLI scenarios or a deploy run. After a schema rename, regenerate the fixtures (`pnpm db:fixtures:generate`) and commit the JSON.

## The database

- **Never reseed or reset.** Change the schema and data only with new migration files, never by editing an applied one. Production runs them at start-up, so a failing migration takes the deploy down.
- **Test a data migration on a copy first** (AGENTS.md, Migrations), and check the result row by row.
- **Back up before applying someone else's destructive migration.** After pulling, read the new migrations. If any drops tables or columns or deletes rows, `pg_dump` the local database to a file outside the repository before you migrate, and say where you saved it.
- **Production data is read-only.**

## Things that cannot be undone

- **Look before you delete, and say exactly what went.** That covers branches, files, rows and plans. List what is there, separate what is already merged or saved elsewhere from what exists only here, then delete. Report anything that existed only locally, with how to get it back if that's still possible.
- **Secrets are never printed.** Read keys from where they are stored and pass them on without echoing them. Never commit `.env` or key files.
- **Tickets the architect wants open stay open.** Ziki ticket numbers aren't GitHub issues: never write "Closes #n" or "Fixes #n" in a PR or commit unless you were told to close that ticket.

## Live Ziki can lag behind main

When you file tickets or call the API on `https://ziki.dev`, the rules are those of the deployed version, not of your checkout. A change merged to `main` isn't live until `/api/health` reports its commit. If live Ziki asks for something your code no longer needs, it hasn't deployed yet: follow what live asks for.
