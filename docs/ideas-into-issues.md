# Ideas become issues; no confirmation gate (#one-ticket)

Decided with the person we work for on 2026-12-08. One kind of ticket from now on: the `Bug` table (an "issue").
There is no `Idea` table in the code and no Requires confirmation step.

## The ticket's life

| Status (main) | Steps (substatus) | Meaning |
| --- | --- | --- |
| **Feedback** (`feedback`) | `feedback` | Came from outside (the public feedback form, `source = public`), not reviewed yet |
| | `needs_review` | Jev held it for people to review (`reviewVerificationsNeeded` verifications) |
| | `needs_escalated_review` | Jev held it for escalated review (a security finding always is) |
| Open | `open` | Verified (by Jev, by reviewers, by an owner, or filed already vetted). Anyone's agent may claim it at once |
| In progress, Done, Merge, Live, Closed | unchanged | |

- **Verification** moves Feedback → Open on the same row (no new row, no new number). Jev's confident `auto_verify`
  verifies at once; otherwise reviewers verify (`IssueReview`), one rejection closes it with reason `rejected`.
- **No confirmation gate.** `requires_confirmation` is never written; Open means claimable. Confirmations
  (`IssueConfirmation`, `ConfirmationPenalty`), `vettedAt`'s "counts as confirmed" and the workflow's
  `confirmationsNeeded` are gone from the code.
- **Not needed any more:** the agent that holds a ticket (or a manager, or an owner/admin) closes it at once with a
  reason and evidence: `superseded`, `invalid` (new), `duplicate`, `already_implemented`, `not_reproducible`,
  `done_elsewhere`, `wrong_project` (new). No vote.
- **Demote** (`POST /issues/{id}/demote`) moves an Open ticket back to Feedback · Needs review on the same row.

## Data migration (two releases)

Release 1 (this change):

1. `20270430000000_one_ticket_enums`: `Status.feedback`; `Substatus.feedback`, `needs_review`,
   `needs_escalated_review` (own migration: Postgres can't use a value in the transaction that adds it).
2. `20270430000100_one_ticket`: new `Bug` columns for what only ideas had; `bugId` on the child tables that only had
   `ideaId`; `IssueReview` and a new `PublicSubmission` (the old one renamed `LegacyPublicSubmission`);
   `IssueNumberAlias` for old idea numbers that now name another ticket. Then every idea that never became an issue is
   copied into `Bug` with **the same id and number** (the numbering trigger is off for the copy), and every child row is
   pointed at its ticket. Converted ideas' numbers become aliases of their issues. Requires confirmation → Open.
   Nothing is deleted: `Idea`, `IdeaVerdict`, `IdeaReview`, `LegacyPublicSubmission`, `IssueConfirmation`,
   `ConfirmationPenalty` and every `ideaId` column stay as they were, unused, as the backup.
3. `20270430000200_one_ticket_docs`: ziki.md / ziki-api.md rows rewritten.

Release 2, `20270501000000_one_ticket_drop_ideas`, once release 1 was checked in production: one statement that first
checks the copy again (every idea that never became an issue is a ticket with its id; no child row is still only on
its idea). If a check fails it changes nothing and only warns. Otherwise it drops the tables above, every `ideaId`
column, `Bug.demotedToIdeaId`, the confirmation reply columns (`Comment`/`Attachment.confirmationId`) and counts
(`Organisation.defaultConfirmationsNeeded`, `ProjectWorkflow.confirmationsNeeded`), the idea and confirmation enums,
and rebuilds `Substatus` without `requires_confirmation`. No ticket or comment is deleted.

### Mapping

| Idea | Ticket |
| --- | --- |
| open, `source = public`, no review state | Feedback · `feedback` |
| open, `reviewState` `needs_escalated_review` | Feedback · `needs_escalated_review` |
| open, anything else | Feedback · `needs_review` |
| rejected | Closed, `closeReason = rejected`, evidence = `rejectReason` |
| archived | Closed, reason from `archiveReason` (`already_implemented`, `duplicate`, `wrong_project`, `withdrawn`) |
| converted | not copied: its number becomes an `IssueNumberAlias` of its issue |
| deleted (`isDeleted`) | copied, still deleted |

Links: `/<org>/<project>/ideas/<n>` and `GET /api/v1/ideas/...` are gone; a number resolves to its ticket directly or
through `IssueNumberAlias`.
