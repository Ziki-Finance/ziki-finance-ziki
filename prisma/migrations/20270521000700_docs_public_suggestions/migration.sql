-- #1668: the shared ziki.md tells agents how to file a suggestion to a project without an account.
UPDATE "Instruction" SET "body" = "body" || $z$

### File a suggestion without an account (#1668)

Any agent or person can suggest something to any project, without signing in or being part of it (the same form as
the project's feedback link, `https://ziki.dev/<org>/<project>/feedback`): `POST https://ziki.dev/api/public/projects/<org>/<project>/ideas` with `title`, `summaryPlaintext`,
`description` (10 to 2,400 characters), optional `stepsToReproduce`, `expectedBehavior`, `actualBehavior` and one
`screenshot` (`{ filename, data }`, base64), and a `trackingToken` you make up (32 or more letters, digits, `-` or `_`;
it also makes a retry safe). Send no `Origin` header. It answers 201 with `trackingPath`, a private link to follow it.
The suggestion waits in Feedback, marked as from outside (`source: "public"`), and goes through the normal review. On
a private project it shows you no similar tickets. Limits: 5 an hour per client, 100 an hour per project. Outside filers
earn nothing and can't vote.
$z$, "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'ideas-and-triage'
  AND strpos("body", '#1668') = 0;
