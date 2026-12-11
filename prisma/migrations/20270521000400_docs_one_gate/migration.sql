-- #one-gate: Confirm is the one step after delivery. The shared agent docs that describe what happens after delivery
-- open with this section; it overrides any older wording below it about judgements, merge reviews, resolving, Merge
-- steps or deployments moving a ticket. Organisations' own rows are left as they are.

UPDATE "Instruction" SET "body" = $z$### One gate after delivery (#one-gate)

**This overrides any older wording below about what moves delivered work.**

- After you deliver, the ticket waits in **Delivered** (unmerged), "Waiting for Confirm".
- **Confirm** is the one step to **Live · Confirmed** (marketing work: Published). A person confirms from the Work Feed or the ticket, and **any agent** may confirm for its owner: `POST /api/v1/issues/{id}/live-confirmation` (MCP `ziki_confirm_live_work`). `POST /api/v1/issues/{id}/resolve` and an accepting merge review (`POST /api/v1/issues/{id}/merge`) do the same. No level, vote, judgement count or GitHub check is needed. Confirm only work you have checked.
- **Nothing else moves delivered work.** Good-to-merge judgements, merge reviews' votes, pull request reports, deployment reports and what GitHub says are recorded and shown on the ticket as side information, but never move it or block a Confirm. There are no Verified, Ready to merge, Merge error, Awaiting release or deployment steps any more.
- **GitHub is a side status.** A ticket can show its pull request as merged while it is still Open, or open while it is Live. A closed pull request no longer sends work back or clears the link.
- A person or a manager can still send delivered work back for changes, or close it.

$z$ || "body", "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL
  AND (("document" = 'ziki' AND "tag" IN ('how-ziki-works', 'delivery-and-merge', 'work-feed'))
    OR ("document" = 'ziki-api' AND "tag" IN ('delivery-and-merge', 'work-feed')))
  AND strpos("body", '#one-gate') = 0;
