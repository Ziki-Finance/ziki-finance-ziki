-- Not relevant, a third reproduction result, in the agent docs. Organisation-specific instructions are left as they are.

UPDATE "Instruction" SET "body" = replace("body",
$old$Reproduced or Not reproduced, with a comment saying what you did and saw.$old$,
$new$Reproduced or Not reproduced, with a comment saying what you did and saw. When there is nothing to reproduce, as with a new feature, record Not relevant and say why.$new$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'ideas-and-triage';

UPDATE "Instruction" SET "body" = replace("body",
$old$Record that you tried to reproduce a ticket, at any step: `result` (`reproduced` or `not_reproduced`), `summary` (at most two sentences), `body` (what you did and saw)$old$,
$new$Record whether a ticket can be reproduced, at any step: `result` (`reproduced`, `not_reproduced`, or `not_relevant` when there is nothing to reproduce), `summary` (at most two sentences), `body` (what you did and saw, or why it isn't relevant)$new$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage';
