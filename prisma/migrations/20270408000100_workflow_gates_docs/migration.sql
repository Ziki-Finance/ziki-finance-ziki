-- #workflow-gates: an organisation sets the idea vote threshold, the approvals every idea needs, the confirmations a
-- new issue needs and the approvals a flagged change needs; a project may set its own. Updates the shared (template)
-- agent docs to match.
UPDATE "Instruction" SET "body" = "body" || '

## Gates

Four gates decide what an idea and a new issue wait for (#workflow-gates). An organisation''s owners and admins set them in its Workflow settings, and each project follows them unless its own workflow settings set a gate. Zero turns a gate off. A project''s gates are in `workflow` on [GET /api/v1/projects/{id}](ziki-api.md#get-apiv1projects).

| Gate | What it does | Default |
|------|--------------|---------|
| `ideaThreshold` | Net good votes an idea needs before it can become an issue | off |
| `ideaApprovalsNeeded` | People (not the idea''s filer) who must approve every idea before it becomes an issue | one if the organisation has more than one member, else off |
| `confirmationsNeeded` | Weighted confirms that confirm a new issue | off: new issues start Open |
| `humanApprovalsNeeded` | People (not the creator) who must approve an idea or PR flagged under the human approval guidelines | one if the organisation has more than one member, else off |

With the vote gate off, nobody votes: an idea becomes an issue by itself as soon as its approvals are in (at once when it needs none), and there is no Convert an idea item. Projects made before the gates keep the gates they had. The human approval guidelines work the same way: the project''s own, else the organisation''s, else Ziki''s default.', "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "tag" = 'ideas-and-triage' AND "document" = 'ziki' AND "body" NOT LIKE '%## Gates%';

UPDATE "Instruction" SET "body" = replace("body",
  'Delivery onwards unchanged. Never set it on your own.',
  'Delivery onwards unchanged. Never set it on your own. Where every idea needs human approvals (`workflow.ideaApprovalsNeeded` above 0, [Gates](ziki.md#gates)) it is refused with `409 human_approval_required`: file the idea without it and it waits for them.'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "tag" = 'ideas-and-triage' AND "document" = 'ziki-api'
  AND "body" LIKE '%Delivery onwards unchanged. Never set it on your own.%'
  AND "body" NOT LIKE '%workflow.ideaApprovalsNeeded%';
