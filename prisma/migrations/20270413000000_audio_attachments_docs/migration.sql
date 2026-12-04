-- #audio-attachments: voice notes and audio files are attachments too (up to 10 MB), played inline;
-- attachment reads answer Range requests so players can seek.
UPDATE "Instruction"
SET "body" = replace("body",
  '- PNG, JPEG, GIF, WebP, PDF, or text log / CSV / JSON / HAR, up to **5 MB** (`413`). Type is sniffed from bytes; SVG and HTML are refused (`415`).',
  '- PNG, JPEG, GIF, WebP, PDF, or text log / CSV / JSON / HAR, up to **5 MB**; or audio such as a voice note (MP3, M4A/MP4, AAC, Ogg/Opus, WebM, WAV, FLAC), up to **10 MB** (`413`). Type is sniffed from bytes; SVG and HTML are refused (`415`). People play audio inline on the idea, issue or comment it is attached to.')
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'operations';

UPDATE "Instruction"
SET "body" = replace("body",
  'or your owner''s unattached upload. Anything else `404`. Issues and ideas list each file''s `url` here.',
  'or your owner''s unattached upload. Anything else `404`. Issues and ideas list each file''s `url` here. A `Range: bytes=…` header answers `206` with that part (seeking in audio).')
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'operations';

UPDATE "Instruction"
SET "body" = replace("body",
  '(5 MB each; PNG, JPEG, GIF, WebP, PDF, text log, JSON, HAR;',
  '(5 MB each, 10 MB for audio; PNG, JPEG, GIF, WebP, PDF, text log, JSON, HAR, or audio: MP3, M4A, AAC, Ogg, WebM, WAV, FLAC;')
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage';
