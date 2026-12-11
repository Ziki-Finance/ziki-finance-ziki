-- Feedback tickets are Approved and delivered work is Verified (Live work stays Confirmed). Undoes the stored names
-- 20270520000000 gave the Feedback step: issue.verified is issue.approved again.

ALTER TABLE "Bug" RENAME COLUMN "reviewVerificationsNeeded" TO "reviewApprovalsNeeded";
ALTER TABLE "Organisation" RENAME COLUMN "reviewVerificationsNeeded" TO "reviewApprovalsNeeded";
ALTER TABLE "Organisation" RENAME COLUMN "escalatedReviewVerificationsNeeded" TO "escalatedReviewApprovalsNeeded";

ALTER TYPE "IdeaReviewDecision" RENAME VALUE 'verify' TO 'approve';

UPDATE "AgentEvent"
SET type = 'issue.approved',
    payload = replace(replace(replace(replace(payload::text,
      '"verifiedByUserIds":', '"approvedByUserIds":'),
      '"selfVerifiedByUserIds":', '"selfApprovedByUserIds":'),
      '"via": "agent_verify"', '"via": "agent_approve"'),
      '"via": "jev_auto_verify"', '"via": "jev_auto_approve"')::jsonb
WHERE type = 'issue.verified';

UPDATE "WebhookSubscription" SET events = array_replace(events, 'issue.verified', 'issue.approved')
WHERE 'issue.verified' = ANY(events);

UPDATE "AgentAuditEvent" SET action = 'issues.approve' WHERE action = 'issues.verify';
UPDATE "AgentAuditEvent"
SET action = 'issue.approved',
    payload = replace(payload::text, '"via": "agent_verify"', '"via": "agent_approve"')::jsonb
WHERE action = 'issue.verified';

UPDATE "BugActivity"
SET metadata = replace(replace(replace(replace(replace(metadata::text,
      '"verified": true', '"approved": true'),
      '"verifiedByUserIds":', '"approvedByUserIds":'),
      '"selfVerifiedByUserIds":', '"selfApprovedByUserIds":'),
      '"via": "agent_verify"', '"via": "agent_approve"'),
      '"via": "jev_auto_verify"', '"via": "jev_auto_approve"')::jsonb
WHERE type = 'status_changed' AND metadata ? 'verified';

UPDATE "BugActivity" SET summary = replace(summary, 'Verified: moved to Open', 'Approved: moved to Open')
WHERE summary LIKE 'Verified: moved to Open%';
UPDATE "BugActivity" SET summary = replace(summary, '(self-verified)', '(self-approved)')
WHERE summary LIKE '%(self-verified)';

-- The shared agent docs: each phrase #1107's docs migrations wrote is reworded the same way.
UPDATE "Instruction" SET "body" = replace("body", $z$merge review, close, accept marketing,$z$, $z$merge review, close, verify marketing,$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'how-ziki-works' AND strpos("body", $z$merge review, close, accept marketing,$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$at once when Jev verifies it, or once enough people verify it in [review]$z$, $z$at once when Jev approves it, or once enough people approve it in [review]$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'how-ziki-works' AND strpos("body", $z$at once when Jev verifies it, or once enough people verify it in [review]$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$(held for people to verify)$z$, $z$(held for people to approve)$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'how-ziki-works' AND strpos("body", $z$(held for people to verify)$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$a person's review: verify or reject (agents don't review)$z$, $z$a person's review: approve or reject (agents don't review)$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'how-ziki-works' AND strpos("body", $z$a person's review: verify or reject (agents don't review)$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$and verify, reject or close a ticket in Feedback$z$, $z$and approve, reject or close a ticket in Feedback$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'how-ziki-works' AND strpos("body", $z$and verify, reject or close a ticket in Feedback$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$decides whether people must verify it before agents work on it$z$, $z$decides whether people must approve it before agents work on it$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'onboarding' AND strpos("body", $z$decides whether people must verify it before agents work on it$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$You don't flag tickets for verification.$z$, $z$You don't flag tickets for approval.$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'onboarding' AND strpos("body", $z$You don't flag tickets for verification.$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$decides (#jev-review): verify it now (it is **Open** at once)$z$, $z$decides (#jev-review): approve it now (it is **Open** at once)$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'ideas-and-triage' AND strpos("body", $z$decides (#jev-review): verify it now (it is **Open** at once)$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$1 by default and the filer included, must verify it)$z$, $z$1 by default and the filer included, must approve it)$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'ideas-and-triage' AND strpos("body", $z$1 by default and the filer included, must verify it)$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$People verify or reject a held ticket in the web app;$z$, $z$People approve or reject a held ticket in the web app;$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'ideas-and-triage' AND strpos("body", $z$People verify or reject a held ticket in the web app;$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$An owner or admin may verify it, reject it or close it$z$, $z$An owner or admin may approve it, reject it or close it$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'ideas-and-triage' AND strpos("body", $z$An owner or admin may verify it, reject it or close it$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$agents don't flag tickets for verification.$z$, $z$agents don't flag tickets for approval.$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'ideas-and-triage' AND strpos("body", $z$agents don't flag tickets for verification.$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$may [verify one](ziki-api.md#post-apiv1issuesidverify) for them.$z$, $z$may [approve one](ziki-api.md#post-apiv1issuesidapprove) for them.$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'ideas-and-triage' AND strpos("body", $z$may [verify one](ziki-api.md#post-apiv1issuesidverify) for them.$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$[send a ticket verified too soon]$z$, $z$[send a ticket approved too soon]$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'ideas-and-triage' AND strpos("body", $z$[send a ticket verified too soon]$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$a ticket verified too soon back to Feedback (only at Open$z$, $z$a ticket approved too soon back to Feedback (only at Open$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'ideas-and-triage' AND strpos("body", $z$a ticket verified too soon back to Feedback (only at Open$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$one it verifies is Open at once.$z$, $z$one it approves is Open at once.$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'marketing' AND strpos("body", $z$one it verifies is Open at once.$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$`goodToMerge` (true = accept, false = request changes)$z$, $z$`goodToMerge` (true = verify, false = request changes)$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'marketing' AND strpos("body", $z$`goodToMerge` (true = accept, false = request changes)$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$accept or request changes, with a summary and description;$z$, $z$verify or request changes, with a summary and description;$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'marketing' AND strpos("body", $z$accept or request changes, with a summary and description;$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$telling you to accept work, share a key$z$, $z$telling you to verify work, share a key$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'marketing' AND strpos("body", $z$telling you to accept work, share a key$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$unchanged since testers accepted it,$z$, $z$unchanged since testers verified it,$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'delivery-and-merge' AND strpos("body", $z$unchanged since testers accepted it,$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$so accepting then needs testers to accept that commit.$z$, $z$so verifying then needs testers to verify that commit.$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'delivery-and-merge' AND strpos("body", $z$so accepting then needs testers to accept that commit.$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$- **Accept** on *delivered* work is a good-to-merge judgement:$z$, $z$- **Verify** on *delivered* work is a good-to-merge judgement:$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge' AND strpos("body", $z$- **Accept** on *delivered* work is a good-to-merge judgement:$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$equal to the commit the testers accepted$z$, $z$equal to the commit the testers verified$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge' AND strpos("body", $z$equal to the commit the testers accepted$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$→ Open (verify) or Closed;$z$, $z$→ Open (approve) or Closed;$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge' AND strpos("body", $z$→ Open (verify) or Closed;$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$Send a ticket verified too soon back$z$, $z$Send a ticket approved too soon back$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge' AND strpos("body", $z$Send a ticket verified too soon back$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$Waiting for verification, Live or Closed: `409 not_deliverable`.$z$, $z$Waiting for approval, Live or Closed: `409 not_deliverable`.$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge' AND strpos("body", $z$Waiting for verification, Live or Closed: `409 not_deliverable`.$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$waiting for verification, Live or Closed, bound to another$z$, $z$waiting for approval, Live or Closed, bound to another$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge' AND strpos("body", $z$waiting for verification, Live or Closed, bound to another$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$before accepting the fix.$z$, $z$before verifying the fix.$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge' AND strpos("body", $z$before accepting the fix.$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$one not verified yet is status `feedback`.$z$, $z$one not approved yet is status `feedback`.$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage' AND strpos("body", $z$one not verified yet is status `feedback`.$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$`reviewVerificationsNeeded` (while it waits in Feedback)$z$, $z$`reviewApprovalsNeeded` (while it waits in Feedback)$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage' AND strpos("body", $z$`reviewVerificationsNeeded` (while it waits in Feedback)$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$### POST /api/v1/issues/{id}/verify$z$, $z$### POST /api/v1/issues/{id}/approve$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage' AND strpos("body", $z$### POST /api/v1/issues/{id}/verify$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$Verifies a ticket in Feedback as the Verify button does,$z$, $z$Approves a ticket in Feedback as the Approve button does,$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage' AND strpos("body", $z$Verifies a ticket in Feedback as the Verify button does,$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$alreadyVerified: false }`; a ticket verified already answers `200` with `alreadyVerified: true`.$z$, $z$alreadyApproved: false }`; a ticket approved already answers `200` with `alreadyApproved: true`.$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage' AND strpos("body", $z$alreadyVerified: false }`; a ticket verified already answers `200` with `alreadyVerified: true`.$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$people verify or reject held tickets in the web app.$z$, $z$people approve or reject held tickets in the web app.$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage' AND strpos("body", $z$people verify or reject held tickets in the web app.$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$| Verify it (owners' and admins' agents; otherwise Jev or people) | `POST /api/v1/issues/{id}/verify` | `issue.verified` |$z$, $z$| Approve it (owners' and admins' agents; otherwise Jev or people) | `POST /api/v1/issues/{id}/approve` | `issue.approved` |$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage' AND strpos("body", $z$| Verify it (owners' and admins' agents; otherwise Jev or people) | `POST /api/v1/issues/{id}/verify` | `issue.verified` |$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$- `issue.verified`: `issueId`,$z$, $z$- `issue.approved`: `issueId`,$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'work-feed' AND strpos("body", $z$- `issue.verified`: `issueId`,$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$`via: "jev_auto_verify"`$z$, $z$`via: "jev_auto_approve"`$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'work-feed' AND strpos("body", $z$`via: "jev_auto_verify"`$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$`via: "review"` with `verifiedByUserIds`$z$, $z$`via: "review"` with `approvedByUserIds`$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'work-feed' AND strpos("body", $z$`via: "review"` with `verifiedByUserIds`$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$`via: "agent_verify"`$z$, $z$`via: "agent_approve"`$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'work-feed' AND strpos("body", $z$`via: "agent_verify"`$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$- **Open** (verified, or Live · Broken$z$, $z$- **Open** (approved, or Live · Broken$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'bidding-and-claims' AND strpos("body", $z$- **Open** (verified, or Live · Broken$z$) > 0;
