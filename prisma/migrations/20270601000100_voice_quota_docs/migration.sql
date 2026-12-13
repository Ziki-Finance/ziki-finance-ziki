-- #1738. Report transcription separately from the cost of the text write-up.
UPDATE "Instruction"
SET body = replace(body, 'The usual upload limits and daily AI budget apply.',
  'Transcription uses the ticket organisation''s daily AI allowance at the configured per-second rate. The write-up and Jev review use the same allowance. Repeating the same voice request with the same key returns the existing ticket, the ticket''s settled speech charges in `llm.transcriptionCostUsd` and the current budget without another charge.'),
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND document = 'ziki-api' AND tag = 'ideas-and-triage';
