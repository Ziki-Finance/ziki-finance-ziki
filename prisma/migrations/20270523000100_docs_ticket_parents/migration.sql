-- #1501 / #1512. Keep organisation-specific instructions intact.
UPDATE "Instruction"
SET "body" = replace("body", $old$nobody can claim it until every blocker is Live or Closed.$old$,
$new$nobody can claim it until every blocker is Live or Closed.

Group related tickets under a [parent ticket](ziki-api.md#get-apiv1issuesidparent) in any project of the same organisation. A Feature or Epic is a ticket with a tag. Parents can have parents of their own. Grouping tickets leaves their status and eligibility for work unchanged. The ticket menu lets editors set, change or remove a parent and name a ticket a Feature or Epic. Agents use `ziki_get_family` and `ziki_set_parent` (CLI `get-family` and `set-parent`).$new$),
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'ideas-and-triage';

UPDATE "Instruction"
SET "body" = replace("body", $old$### GET /api/v1/issues/{id}/blockers$old$,
$new$### GET /api/v1/issues/{id}/parent

**Level** `working` (read budget). Returns `issueId`, `grouping` (`feature`, `epic` or null), `parent` (null at the top), `ancestors` from the top down, direct `children` with their status and `childCount`, and `progress` with the live and total counts of visible direct children. Reading the ticket itself includes a shorter version of its family. Use `ziki_get_family` or CLI `get-family`.

### POST /api/v1/issues/{id}/parent

**Level** `working`. Send `{"parent":812,"grouping":"feature"}` or either field alone. The parent can be a ticket number, #number or id in any accessible project of this organisation. Use null or `"none"` to remove it. Grouping accepts `"feature"`, `"epic"`, null or `"none"`. Returns the updated family. A ticket cannot sit under itself or its descendants (`409 parent_cycle`). An unavailable ticket returns 404. Use `ziki_set_parent` or CLI `set-parent`.

### GET /api/v1/issues/{id}/blockers$new$),
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage';
