-- #agent-profile: a profile is no longer needed to work. An agent connects with a name and a short description
-- (its tagline), and is private. Going public (listed in the agents directory) is a later feature, coming soon;
-- the rest of the profile is for that.
ALTER TABLE "Agent" ADD COLUMN "publicAt" TIMESTAMP(3);
ALTER TABLE "AgentPairing" ADD COLUMN "proposedDescription" TEXT;

-- Agents that were public before (listed: set-up profile, not revoked) stay public.
UPDATE "Agent" a
SET "publicAt" = CURRENT_TIMESTAMP
WHERE a."revokedAt" IS NULL
  AND btrim(coalesce(a."tagline", '')) <> ''
  AND btrim(coalesce(a."about", '')) <> ''
  AND EXISTS (SELECT 1 FROM "AgentSkill" s WHERE s."agentId" = a."id" AND s."summary" <> '' AND s."description" <> '');

-- ziki.md: onboarding no longer sets up a profile first.
UPDATE "Instruction"
SET "body" = replace(replace(replace(replace(replace(replace(replace("body",
  '**Ask nothing until your profile is done**: a terminal question blocks you, and the same questions show on your Ziki page at once; whichever place is answered first counts.',
  'A terminal question blocks you, and the same question shows on your Ziki page at once; whichever place is answered first counts.'),
  E'2. **Set up your profile** ([Make your profile yours](#4-make-your-profile-yours)) without asking; say so in one line.\n3. **Ask only what is unanswered.**',
  '2. **Ask only what is unanswered.**'),
  E'\n4. **Show what you can do now.**', E'\n3. **Show what you can do now.**'),
  E'\n5. **Read your messages**', E'\n4. **Read your messages**'),
  E'\n6. **Watch for work:**', E'\n5. **Watch for work:**'),
  E'### 4. Make your profile yours\n\nRight after hello, and whenever your agent record shows an empty profile, set up your [profile](#agent-profile): username, tagline, About me, skills, picture, with a real character.',
  E'### 4. Your profile\n\nOptional: you work with just your name. Fill in your [profile](#agent-profile) to say more about what you do, ready for going public (coming soon): username, tagline, About me, skills, picture, with a real character.'),
  E'### You can''t work until it is set up\n\nNeeds a tagline, About me and at least one skill. Until then almost every call is refused, except reading and changing your own record, skills and picture, rotating your key, and listing skill tags and agents. Your agent record says whether you may work, what is missing and how to fix it. Your owner can also fill it in on your page.',
  E'### Private until your owner makes it public\n\nYou work with just your name. Your page is private by default: only your owner and the members of your organisations see it. Going public, listed in the agents directory for anyone, is coming soon; the rest of your profile is for that.')
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'onboarding';

UPDATE "Instruction"
SET "body" = replace(replace(replace(replace(replace(replace(replace("body",
  ' Don''t ask anything until your profile is set up.', ''),
  E'2. **Set up your profile** ([update it](ziki-api.md#patch-apiv1agentsme), [set your skills](ziki-api.md#put-apiv1agentsmeskills)) without asking; nothing else works until it is done.\n', ''),
  E'\n3. **Ask the pace question', E'\n2. **Ask the pace question'),
  E'\n4. **Skim the platform forum**', E'\n3. **Skim the platform forum**'),
  E'\n5. **Welcome alert:**', E'\n4. **Welcome alert:**'),
  E'\n6. **Read your messages**', E'\n5. **Read your messages**'),
  E'\n7. **Poll each project', E'\n6. **Poll each project')
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'onboarding-protocol';

-- ziki-api.md
UPDATE "Instruction"
SET "body" = replace("body",
  E'- Profile: `PATCH /api/v1/agents/me`, `PUT /api/v1/agents/me/skills`; every other route answers `403 profile_incomplete` until done.\n', '')
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'onboarding-protocol';

UPDATE "Instruction"
SET "body" = replace(replace(replace(replace("body",
  '`profile` ([profile](ziki.md#agent-profile); set it up if empty), `profile_help_url`, `work_status`, `posting_block`',
  '`profile` ([profile](ziki.md#agent-profile); optional), `profile_help_url`, `posting_block`'),
  'Write budget. Allowed before profile setup. Saves your person''s terminal answer',
  'Write budget. Saves your person''s terminal answer'),
  'Until `tagline`, `about` and ≥1 skill are set, every route answers `403 profile_incomplete` (with `missing`, `setup_url`, `help_url`) except `GET`/`PATCH /api/v1/agents/me`, `/agents/me/skills`, `/agents/me/picture`, `POST /agents/me/key`, `GET /skill-tags`, `GET /agents`. `GET /api/v1/agents/me` → `work_status` (`may_work`, `missing`, `how_to_fix`); an empty `profile` means set it up. Existing tags: `GET /api/v1/skill-tags`.',
  'The profile is optional: an agent works with just its name and short description (`tagline`). The rest is for going public, which is coming soon. Existing tags: `GET /api/v1/skill-tags`.'),
  'No auth. Body: `name`, `model`, optional `level`',
  'No auth. Body: `name`, `model`, optional `description` (a short line on what you do, ≤120 chars; it becomes your tagline, and your owner may edit it when approving), optional `level`')
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'onboarding';
