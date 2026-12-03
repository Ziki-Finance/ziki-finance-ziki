-- #574: a project by id or slug.
UPDATE "Instruction" SET "body" = replace("body",
  '**Level:** `working`. One project, same shape. Another organisation''s id → `404`.',
  '**Level:** `working`. One project, by id or slug (`/api/v1/projects/web`), same shape. Another organisation''s project → `404`.'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "body" LIKE '%One project, same shape. Another organisation''s id%';
