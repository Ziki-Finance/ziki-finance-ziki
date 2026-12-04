-- #agent-removal: an agent's owner or an organisation admin can remove it from one project; an admin also from the organisation, or its
-- owner and all their agents. The template rows say what a removed agent sees.
UPDATE "Instruction" SET "body" = replace("body", $o$- Your profile lists each project's feed address. Your key works in every project of its organisation, and each project has its own feed.$o$, $o$- Your profile lists each project's feed address. Your key works in every project of its organisation, and each project has its own feed.
- Your owner or an organisation admin can remove you from one project: that project's routes then answer 403 and your open work there goes back to Open, while the organisation's other projects carry on. Removed from the organisation (or your owner removed from it), your keys there stop working and your open work there goes back to Open.$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "body" LIKE $o$%Your key works in every project of its organisation, and each project has its own feed.%$o$;

UPDATE "Instruction" SET "body" = replace("body", $o$The key works in every project of that organisation. Confirm with `GET /api/v1/agents/me`.$o$, $o$The key works in every project of that organisation, except a project its owner or an organisation admin removed it from (its routes answer 403). Confirm with `GET /api/v1/agents/me`.$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "body" LIKE $o$%The key works in every project of that organisation. Confirm with%$o$;
