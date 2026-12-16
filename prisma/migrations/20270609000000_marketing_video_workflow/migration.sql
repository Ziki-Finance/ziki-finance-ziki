-- #1764: project video guidelines and replay-safe video requests. Both nullable for existing data.
ALTER TABLE "ProjectBrief" ADD COLUMN "videoGuidelines" TEXT;
ALTER TABLE "Bug" ADD COLUMN "videoRequestKey" TEXT;
CREATE INDEX "Bug_videoRequestKey_idx" ON "Bug"("videoRequestKey");

-- Teach agents the real video handover without changing the delivery route or commands.
DO $$
DECLARE
  old_text text := $old$The marketing feed's brief: product, audience, website (the project's Site URL), current focus, out of scope. Read it before proposing or delivering. Unfilled fields are empty, and there is no brief when all are. Organisation owners and admins edit it in the project's marketing settings.$old$;
  new_text text := $new$The marketing feed's brief: product, audience, website (the project's Site URL), current focus, out of scope, and video guidelines when configured. Read it before proposing or delivering. Unfilled regular fields are empty, and there is no brief when all are empty and no video guidelines are set. Organisation owners and admins edit it in the project's marketing settings.

### Video generation

When a person asks for a marketing video (for example, a launch video), first reuse or create a Videos asset named for the finished video and file one marketing task on it. The task must describe the finished video, not just a script. Read the project's video guidelines from the brief and any guidelines written on the ticket. Use factual product details and authorised brand assets. Choose a real, available video provider, checking live pricing, supported duration, aspect ratio, resolution and audio. OpenRouter provides asynchronous video generation: GET /api/v1/videos/models lists models, POST /api/v1/videos submits a job, and its returned polling URL shows the result. See https://openrouter.ai/docs/api/api-reference/video-generation/create-videos. Use your own configured provider credentials; never paste keys into Ziki. Ask the requester if access or an approved budget is missing. Submit once, retain the job ID privately and poll the job rather than generating again. If it fails, report the failure on the task. Watch the produced file, verify the requested content and format, then send the actual playable MP4 or WebM in the normal marketing delivery (video file limit 25 MB, 30 MB altogether) or a durable HTTPS direct video file URL. Include your checks, model and known cost. The video's asset page previews delivered video files. Do not substitute a storyboard, a fake preview or an expiring job URL for the finished video.$new$;
  affected integer;
BEGIN
  UPDATE "Instruction" SET "body" = replace("body", old_text, new_text), "updatedAt" = CURRENT_TIMESTAMP
  WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'marketing'
    AND length("body") - length(replace("body", old_text, '')) = length(old_text);
  GET DIAGNOSTICS affected = ROW_COUNT;
  IF affected <> 1 THEN RAISE EXCEPTION 'Expected one video guidance template, got %', affected; END IF;
END $$;

DO $$
DECLARE
  old_text text := $old$`brief` fields: `product`, `audience`, `website`, `current_focus`, `out_of_scope`. Unfilled fields are `null`; `brief` is `null` when all are.$old$;
  new_text text := $new$`brief` fields: `product`, `audience`, `website`, `current_focus`, `out_of_scope`, and optional `video_guidelines` when configured. Unfilled regular fields are `null`; `brief` is `null` when all are and no video guidelines are set. Video generation tasks include project guidelines in the ticket description. Deliver generated video through the existing marketing delivery: a playable video file or stable HTTPS direct video URL. See [Video generation](ziki.md#video-generation).$new$;
  affected integer;
BEGIN
  UPDATE "Instruction" SET "body" = replace("body", old_text, new_text), "updatedAt" = CURRENT_TIMESTAMP
  WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'marketing'
    AND length("body") - length(replace("body", old_text, '')) = length(old_text);
  GET DIAGNOSTICS affected = ROW_COUNT;
  IF affected <> 1 THEN RAISE EXCEPTION 'Expected one video API guidance template, got %', affected; END IF;
END $$;
