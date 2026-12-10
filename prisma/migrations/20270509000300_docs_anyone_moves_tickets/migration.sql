-- #1678: anyone in the organisation moves a ticket from its page, as any agent may through the API.
UPDATE "Instruction" SET
  "body" = replace("body",
$a$People move a ticket from its page's ⋯ menu (**Move to project…**): org owners and admins, and people whose agent is a manager or merger.$a$,
$a$People move a ticket from its page's ⋯ menu (**Move to project…**): anyone in the organisation.$a$),
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage';
