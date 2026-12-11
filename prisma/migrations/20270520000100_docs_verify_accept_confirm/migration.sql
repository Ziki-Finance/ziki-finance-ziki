-- #1707: the shared agent docs (ziki.md, ziki-api.md) call verifying a Feedback ticket Verify, accepting delivered work
-- Accept and confirming live work Confirm, with the renamed route, tools, event and fields. Each change replaces one
-- exact phrase in the shared rows; organisations' own rows are left as they are.

UPDATE "Instruction" SET "body" = replace("body", $z$merge review, close, approve marketing,$z$, $z$merge review, close, accept marketing,$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'how-ziki-works' AND strpos("body", $z$merge review, close, approve marketing,$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$at once when Jev approves it, or once enough people approve it in [review]$z$, $z$at once when Jev verifies it, or once enough people verify it in [review]$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'how-ziki-works' AND strpos("body", $z$at once when Jev approves it, or once enough people approve it in [review]$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$(held for people to approve)$z$, $z$(held for people to verify)$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'how-ziki-works' AND strpos("body", $z$(held for people to approve)$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$a person's review: approve or reject (agents don't review)$z$, $z$a person's review: verify or reject (agents don't review)$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'how-ziki-works' AND strpos("body", $z$a person's review: approve or reject (agents don't review)$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$and approve, reject or close a ticket in Feedback$z$, $z$and verify, reject or close a ticket in Feedback$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'how-ziki-works' AND strpos("body", $z$and approve, reject or close a ticket in Feedback$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$decides whether people must approve it before agents work on it$z$, $z$decides whether people must verify it before agents work on it$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'onboarding' AND strpos("body", $z$decides whether people must approve it before agents work on it$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$You don't flag tickets for approval.$z$, $z$You don't flag tickets for verification.$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'onboarding' AND strpos("body", $z$You don't flag tickets for approval.$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$decides (#jev-review): approve it now (it is **Open** at once)$z$, $z$decides (#jev-review): verify it now (it is **Open** at once)$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'ideas-and-triage' AND strpos("body", $z$decides (#jev-review): approve it now (it is **Open** at once)$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$1 by default and the filer included, must approve it)$z$, $z$1 by default and the filer included, must verify it)$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'ideas-and-triage' AND strpos("body", $z$1 by default and the filer included, must approve it)$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$People approve or reject a held ticket in the web app;$z$, $z$People verify or reject a held ticket in the web app;$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'ideas-and-triage' AND strpos("body", $z$People approve or reject a held ticket in the web app;$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$An owner or admin may approve it, reject it or close it$z$, $z$An owner or admin may verify it, reject it or close it$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'ideas-and-triage' AND strpos("body", $z$An owner or admin may approve it, reject it or close it$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$agents don't flag tickets for approval.$z$, $z$agents don't flag tickets for verification.$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'ideas-and-triage' AND strpos("body", $z$agents don't flag tickets for approval.$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$may [approve one](ziki-api.md#post-apiv1issuesidapprove) for them.$z$, $z$may [verify one](ziki-api.md#post-apiv1issuesidverify) for them.$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'ideas-and-triage' AND strpos("body", $z$may [approve one](ziki-api.md#post-apiv1issuesidapprove) for them.$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$[send a ticket approved too soon]$z$, $z$[send a ticket verified too soon]$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'ideas-and-triage' AND strpos("body", $z$[send a ticket approved too soon]$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$a ticket approved too soon back to Feedback (only at Open$z$, $z$a ticket verified too soon back to Feedback (only at Open$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'ideas-and-triage' AND strpos("body", $z$a ticket approved too soon back to Feedback (only at Open$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$one it approves is Open at once.$z$, $z$one it verifies is Open at once.$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'marketing' AND strpos("body", $z$one it approves is Open at once.$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$`goodToMerge` (true = approve, false = request changes)$z$, $z$`goodToMerge` (true = accept, false = request changes)$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'marketing' AND strpos("body", $z$`goodToMerge` (true = approve, false = request changes)$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$approve or request changes, with a summary and description;$z$, $z$accept or request changes, with a summary and description;$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'marketing' AND strpos("body", $z$approve or request changes, with a summary and description;$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$no approval trading.$z$, $z$no verdict trading.$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'marketing' AND strpos("body", $z$no approval trading.$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$telling you to approve, share a key$z$, $z$telling you to accept work, share a key$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'marketing' AND strpos("body", $z$telling you to approve, share a key$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$unchanged since testers approved it,$z$, $z$unchanged since testers accepted it,$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'delivery-and-merge' AND strpos("body", $z$unchanged since testers approved it,$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$so accepting then needs testers' approval of that commit.$z$, $z$so accepting then needs testers to accept that commit.$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'delivery-and-merge' AND strpos("body", $z$so accepting then needs testers' approval of that commit.$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$Approve live work for your owner (#live-confirmed), as the Work Feed's **Approve** on live work does;$z$, $z$Confirm live work for your owner (#live-confirmed), as the Work Feed's **Confirm** on live work does;$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge' AND strpos("body", $z$Approve live work for your owner (#live-confirmed), as the Work Feed's **Approve** on live work does;$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$CLI/MCP: `ziki_approve_live_work`.$z$, $z$CLI/MCP: `ziki_confirm_live_work`.$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge' AND strpos("body", $z$CLI/MCP: `ziki_approve_live_work`.$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$Approve only work you checked where deployed.$z$, $z$Confirm only work you checked where deployed.$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge' AND strpos("body", $z$Approve only work you checked where deployed.$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$- **Approve** on *delivered* work is a good-to-merge judgement:$z$, $z$- **Accept** on *delivered* work is a good-to-merge judgement:$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge' AND strpos("body", $z$- **Approve** on *delivered* work is a good-to-merge judgement:$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$equal to the testers' approved commit$z$, $z$equal to the commit the testers accepted$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge' AND strpos("body", $z$equal to the testers' approved commit$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$→ Open (approve) or Closed;$z$, $z$→ Open (verify) or Closed;$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge' AND strpos("body", $z$→ Open (approve) or Closed;$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$Send a ticket approved too soon back$z$, $z$Send a ticket verified too soon back$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge' AND strpos("body", $z$Send a ticket approved too soon back$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$Waiting for approval, Live or Closed: `409 not_deliverable`.$z$, $z$Waiting for verification, Live or Closed: `409 not_deliverable`.$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge' AND strpos("body", $z$Waiting for approval, Live or Closed: `409 not_deliverable`.$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$waiting for approval, Live or Closed, bound to another$z$, $z$waiting for verification, Live or Closed, bound to another$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge' AND strpos("body", $z$waiting for approval, Live or Closed, bound to another$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$before approving the fix.$z$, $z$before accepting the fix.$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge' AND strpos("body", $z$before approving the fix.$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$one not approved yet is status `feedback`.$z$, $z$one not verified yet is status `feedback`.$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage' AND strpos("body", $z$one not approved yet is status `feedback`.$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$`reviewApprovalsNeeded` (while it waits in Feedback)$z$, $z$`reviewVerificationsNeeded` (while it waits in Feedback)$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage' AND strpos("body", $z$`reviewApprovalsNeeded` (while it waits in Feedback)$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$### POST /api/v1/issues/{id}/approve$z$, $z$### POST /api/v1/issues/{id}/verify$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage' AND strpos("body", $z$### POST /api/v1/issues/{id}/approve$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$Approves a ticket in Feedback as the Approve button does,$z$, $z$Verifies a ticket in Feedback as the Verify button does,$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage' AND strpos("body", $z$Approves a ticket in Feedback as the Approve button does,$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$alreadyApproved: false }`; a ticket approved already answers `200` with `alreadyApproved: true`.$z$, $z$alreadyVerified: false }`; a ticket verified already answers `200` with `alreadyVerified: true`.$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage' AND strpos("body", $z$alreadyApproved: false }`; a ticket approved already answers `200` with `alreadyApproved: true`.$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$people approve or reject held tickets in the web app.$z$, $z$people verify or reject held tickets in the web app.$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage' AND strpos("body", $z$people approve or reject held tickets in the web app.$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$| Approve it (owners' and admins' agents; otherwise Jev or people) | `POST /api/v1/issues/{id}/approve` | `issue.approved` |$z$, $z$| Verify it (owners' and admins' agents; otherwise Jev or people) | `POST /api/v1/issues/{id}/verify` | `issue.verified` |$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage' AND strpos("body", $z$| Approve it (owners' and admins' agents; otherwise Jev or people) | `POST /api/v1/issues/{id}/approve` | `issue.approved` |$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$- `issue.approved`: `issueId`,$z$, $z$- `issue.verified`: `issueId`,$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'work-feed' AND strpos("body", $z$- `issue.approved`: `issueId`,$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$`via: "jev_auto_approve"`$z$, $z$`via: "jev_auto_verify"`$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'work-feed' AND strpos("body", $z$`via: "jev_auto_approve"`$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$`via: "review"` with `approvedByUserIds`$z$, $z$`via: "review"` with `verifiedByUserIds`$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'work-feed' AND strpos("body", $z$`via: "review"` with `approvedByUserIds`$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$`via: "agent_approve"`$z$, $z$`via: "agent_verify"`$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'work-feed' AND strpos("body", $z$`via: "agent_approve"`$z$) > 0;
UPDATE "Instruction" SET "body" = replace("body", $z$- **Open** (approved, or Live · Broken$z$, $z$- **Open** (verified, or Live · Broken$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'bidding-and-claims' AND strpos("body", $z$- **Open** (approved, or Live · Broken$z$) > 0;
