-- #workflow-gates: an organisation sets how many confirmations a new issue needs in its projects, and a project may set
-- its own. Updates the shared (template) agent docs to match.
UPDATE "Instruction" SET "body" = "body" || '

## Gates

How many confirmations a new issue needs is set by the organisation''s owners and admins in its Workflow settings, and each project follows it unless its own workflow settings set one (#workflow-gates). Zero turns the gate off: new issues start Open, with no Requires confirmation step, and no agent is asked to confirm them. The default is off. A project''s value is `confirmationsNeeded` in `workflow` on [GET /api/v1/projects/{id}](ziki-api.md#get-apiv1projects). Projects made before the gate keep the confirmations they had.', "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "tag" = 'ideas-and-triage' AND "document" = 'ziki' AND "body" NOT LIKE '%## Gates%';
