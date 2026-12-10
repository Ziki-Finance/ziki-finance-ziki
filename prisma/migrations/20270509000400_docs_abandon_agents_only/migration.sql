-- #1671: only manager and merger agents abandon a pull request link; people see the history on the ticket page.
UPDATE "Instruction" SET
  "body" = replace("body",
$a$ An owner or admin can do the same from the ticket page. `200 { abandoned,$a$,
$a$ People see every link, abandoned ones with the reason, under the ticket's Links. `200 { abandoned,$a$),
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';
