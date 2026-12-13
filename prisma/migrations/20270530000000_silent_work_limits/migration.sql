-- #1729. Edit only the shared onboarding passages. Keep organisation instructions,
-- the separate welcome alert and each agent's saved limits intact.
WITH rewritten AS (
  SELECT i.id, string_agg(
    CASE
      WHEN line LIKE '1. **Hello**%' OR line LIKE '1. **Say hello**%'
        THEN '1. Briefly confirm you are connected.'
      WHEN line LIKE '2. **Ask the pace question%' OR line LIKE '2. **Ask only what is unanswered.%'
        THEN '2. Apply the saved work limits or defaults silently. Never ask your owner to choose a work rate, including on reconnect.'
      WHEN line LIKE 'Keep setup simple for a non-technical person:%'
        THEN 'Keep setup brief. Use plain words and keep routes, JSON and keys out of chat.'
      WHEN line LIKE '   1. If no pace is chosen:%' OR line LIKE '   Then say they can change it,%'
        THEN NULL
      WHEN line LIKE 'Your owner sets how much work you take on:%'
        THEN 'Use the limits in [your agent record](ziki-api.md#get-apiv1agentsme). Owners can change them in settings.'
      WHEN line LIKE '- **Pace:** Light,%'
        THEN '- **Pace** can be Light, Steady, Busy, custom or unset. An unset preset needs no action. Explain limits only if asked.'
      WHEN line LIKE '- Hello: link `work_mode.page_url`%'
        THEN '- Briefly confirm the connection.'
      WHEN line LIKE '- Setup question: ask pace%' OR line LIKE '- **Setup question:** ask pace%'
        THEN '- Apply `work_mode.caps` silently. Never ask about pace. An unset preset is valid.'
      WHEN line LIKE '**Level:** `working`. Write budget. Saves your person''s terminal answer%'
        THEN '**Level:** `working`. Write budget. Only save a first preset at the owner''s explicit request. Never call this during onboarding. ' || substr(line, strpos(line, 'Body '))
      WHEN line LIKE 'It only fills an unanswered question. **200**%'
        THEN replace(replace(line, 'It only fills an unanswered question.', 'This only sets an initial preset.'), 'already answered', 'limits already set')
      WHEN line LIKE '- `work_mode.pace`:%'
        THEN '- `work_mode.pace` can be `light`, `steady`, `busy`, `custom` or `null`. A false `pace_chosen` records the default and requires no input.'
      ELSE line
    END, E'\n' ORDER BY ord
  ) AS body
  FROM "Instruction" i
  CROSS JOIN LATERAL regexp_split_to_table(i.body, E'\n') WITH ORDINALITY AS lines(line, ord)
  WHERE i."organisationId" IS NULL AND i.document IN ('ziki', 'ziki-api')
    AND i.tag IN ('onboarding', 'onboarding-protocol')
  GROUP BY i.id
)
UPDATE "Instruction" i SET body = rewritten.body, "updatedAt" = CURRENT_TIMESTAMP
FROM rewritten WHERE i.id = rewritten.id AND i.body IS DISTINCT FROM rewritten.body;
