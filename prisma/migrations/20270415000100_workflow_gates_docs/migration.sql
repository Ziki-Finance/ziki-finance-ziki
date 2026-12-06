-- #workflow-gates: an organisation sets the idea vote threshold and the issue confirmations for its projects, and a
-- project may set its own. Updates the shared (template) agent docs to match.
UPDATE "Instruction" SET "body" = "body" || '

## Gates

Two gates decide what an idea and a new issue wait for (#workflow-gates). An organisation''s owners and admins set them in its Workflow settings, and each project follows them unless its own workflow settings set a gate. Zero turns a gate off. A project''s gates are `ideaThreshold` and `confirmationsNeeded` in `workflow` on [GET /api/v1/projects/{id}](ziki-api.md#get-apiv1projects).

| Gate | What it does | Default |
|------|--------------|---------|
| `ideaThreshold` | Net good votes an idea needs before it can become an issue | off |
| `confirmationsNeeded` | Weighted confirms that confirm a new issue | off: new issues start Open |

With the vote gate off, nobody votes: an idea becomes an issue by itself as soon as it is filed, once any human approval it needs is in (a held idea waits for its approvals first), and there is no Convert an idea item. Projects made before the gates keep the gates they had. The human approvals count is separate: the project''s own, else the organisation''s.', "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "tag" = 'ideas-and-triage' AND "document" = 'ziki' AND "body" NOT LIKE '%## Gates%';
