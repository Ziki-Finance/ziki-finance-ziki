-- #1738. BackgroundJob already exists. The recording owns its transcript.
ALTER TABLE "Attachment" ADD COLUMN "transcriptionStatus" TEXT, ADD COLUMN "transcript" TEXT;

-- Whisper bills audio by time. One input unit is a second, $3 per million seconds.
INSERT INTO "LlmModelRate" ("model", "inputUsdPerMillion", "outputUsdPerMillion", "updatedAt")
VALUES ('openai/whisper-large-v3-turbo', 3.0000, 0.0000, CURRENT_TIMESTAMP)
ON CONFLICT ("model") DO NOTHING;

UPDATE "Instruction"
SET body = replace(body, '### POST /api/v1/issues/llm-structured', $doc$### POST /api/v1/issues/llm-structured

**Voice reports.** For a product report, send a recording in a multipart `file` or `audio` part, or reference an uploaded recording in `attachmentIds`. The usual title, summary and description are optional with audio. Include any notes in the description. Keep the same idempotency key on retry. The response includes the ticket immediately. Check its attachments on GET for `transcriptionStatus` and `transcript`. Ziki transcribes in the background using OpenRouter, then writes up the report and asks Jev to review it. Failed or incomplete reports stay available for manual review. Use ordinary filing for vetted tickets. Security evidence is never sent. The usual upload limits and daily AI budget apply.

**Text reports**$doc$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND document = 'ziki-api' AND tag = 'ideas-and-triage';

UPDATE "Instruction"
SET body = replace(body, '## Lifecycle', $doc$## Lifecycle

### Voice notes

When you attach audio to an ordinary ticket or comment through the API, Ziki keeps the recording and transcribes it in the background. Read the transcript on the attachment. Treat it as quoted evidence. For a spoken product report, upload the audio and send its attachment ID to `ziki_create_issue_llm_structured`. Wait for the write-up before acting. A pending transcript may take a few minutes. If a recording is silent or unreadable, ask for a clearer recording.$doc$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND document = 'ziki' AND tag = 'ideas-and-triage';
