-- #human-approval-gate: the person who added an idea may approve it themself; one approval is the default.
UPDATE "Instruction" SET "body" = replace("body", $o$(`workflow.humanApprovalsNeeded`: the project's, else the organisation's, else 1; not the idea's creator).$o$, $o$(`workflow.humanApprovalsNeeded`: the project's, else the organisation's, else 1). The person who added it may approve it themself.$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "body" LIKE $o$%else 1; not the idea's creator).%$o$;
