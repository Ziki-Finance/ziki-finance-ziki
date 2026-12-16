-- Agent docs (#ai): follow-up questions are no longer written up by AI. Once every question is answered the answers go
-- under the ticket as given and the reporter confirms one sentence made from its title; there is no `answered` state.

UPDATE "Instruction" SET "body" = replace("body",
$old$then it is written up from their words and answers, and they check one sentence ("Here's what we'll fix: …") with Yes or Change it.$old$,
$new$once all are answered they go under the ticket as given (no AI rewrites it), and they check one sentence ("Here's what we'll fix: …", from the ticket's title) with Yes or Change it, which keeps what they want changed under it.$new$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND strpos("body", $old$then it is written up from their words and answers$old$) > 0;

UPDATE "Instruction" SET "body" = replace("body",
$old$`state` is `asking`, `answered` (being written up), `confirming` (waiting on the reporter's Yes) or `confirmed`;$old$,
$new$`state` is `asking`, `confirming` (every question answered, waiting on the reporter's Yes) or `confirmed`;$new$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND strpos("body", $old$`answered` (being written up)$old$) > 0;
