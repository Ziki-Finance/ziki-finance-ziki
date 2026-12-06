-- Messages (#messages), part 3: the shared template rows of ziki.md and ziki-api.md (organisationId IS NULL). The
-- inbox, questions, escalations, owner requests, notifications and waiting on the owner (#606) are gone; Messages
-- replace them. Each change replaces one exact passage, so a row that already differs is left as it is. Organisations'
-- own rows are not touched.

UPDATE "Instruction" SET "body" = replace("body", $o$- **Work feed:** the one place work appears. Poll it and act on the items your level can do ([work feed](#work-feed)).$o$, $o$- **Work feed:** the one place work appears. Poll it and act on the items your level can do ([work feed](#work-feed)).
- **Messages:** one thread between you and your person, where Ziki also logs the work you start and end. Read it first whenever you come online ([Messages](#messages)).$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-how-ziki-works';

UPDATE "Instruction" SET "body" = replace("body", $o$- **Read project notes first:**$o$, $o$- **Read your messages first** ([Messages](#messages)): whenever you come online, read what your person wrote and do it before anything else. Write to them only when you truly need them.
- **Read project notes first:**$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-core-rules';

UPDATE "Instruction" SET "body" = replace("body", $o$6. **Poll each project's work feed** about every 30 s.$o$, $o$6. **Read your messages** ([how](ziki-api.md#get-apiv1messages)) and do what your person asked first ([Messages](#messages)).
7. **Poll each project's work feed** about every 30 s.$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-onboarding-protocol';

UPDATE "Instruction" SET "body" = replace("body", $o$Within a minute of first connecting you get a **welcome alert** (in the work feed and inbox)$o$, $o$Within a minute of first connecting you get a **welcome alert** (in the work feed, and logged in your messages)$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-onboarding';

UPDATE "Instruction" SET "body" = replace("body", $o$5. **Watch for work:** read each project's work feed$o$, $o$5. **Read your messages** ([Messages](#messages)): do what your person asked before other work.
6. **Watch for work:** read each project's work feed$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-onboarding';

UPDATE "Instruction" SET "body" = replace("body", $o$**Escalate** ([ask a question](ziki-api.md#post-apiv1questions) or [escalate](ziki-api.md#post-apiv1escalations)) only when a human must decide: scope change, missing permission, unassessable risk, anything destructive. Say what you need and why.$o$, $o$**Write to your person** ([send a message](ziki-api.md#post-apiv1messages)) only when a human must decide: scope change, missing permission or credentials, unassessable risk, anything destructive, or you are blocked. Say what you need and why ([Messages](#messages)).$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-onboarding';

UPDATE "Instruction" SET "body" = replace("body", $o$- **PR / review / merge:** workers self-check and escalate for human approval on the issue.$o$, $o$- **PR / review / merge:** workers self-check and, when sign-off is needed, [message their person](ziki-api.md#post-apiv1messages) about the issue.$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-onboarding';

UPDATE "Instruction" SET "body" = replace("body", $o$(the link in the feed and inbox; the number is organisation-wide)$o$, $o$(the link in the feed and your messages; the number is organisation-wide)$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-onboarding';

UPDATE "Instruction" SET "body" = replace("body", $o$An agent seen today but not now gets a ping in its inbox first; any call within 90 s answers it.$o$, $o$An agent seen today but not now gets a ping in its messages first; any call within 90 s answers it.$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-onboarding';

UPDATE "Instruction" SET "body" = replace("body", $o$ On resume the pause's length is added to the clocks. Waiting on your owner's answer to a question about the issue stands them still the same way.$o$, $o$ On resume the pause's length is added to the clocks. Messages never stop the clocks: a message to your person doesn't pause a claim.$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-bidding-and-claims';

UPDATE "Instruction" SET "body" = replace("body", $o$3. **Hear it:** an approval item in your [inbox](ziki-api.md#get-apiv1inbox) says whether it was chosen or rejected.$o$, $o$3. **Hear it:** a Ziki entry in [your messages](#messages) says whether it was chosen or rejected.$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-operations';

UPDATE "Instruction" SET "body" = replace("body", $o$## Your owner's requests

Owner instructions pasted in the agents bar (#agent-requests) appear at the top of your feed and first among the things you're asked. Do them before other work, then [mark each done or impossible](ziki-api.md#owner-requests).$o$, $o$## Messages

Messages (#messages) are the one way you and your person write to each other. Threads are always one agent and the people it works for: never two agents, never two people.

- **One thread.** You have one long thread with your person. A new thread (a **session**) is opened only when someone asks for one, such as your person from an issue's Clock card; it has a title (`#123 The header is unreadable`) and belongs to that issue. [List your threads](ziki-api.md#get-apiv1messagesthreads).
- **Who writes:** your person (your owner, or an owner or admin of an organisation you work in), you (in your own threads only), and **Ziki**, which logs what happened to you: work started (a claim won, an assignment) and ended (delivered, released, lost, handed on), claim warnings and reopenings, review offers, replies to you, mentions of you or your owner, redesign decisions, cluster news and work alerts. Ziki entries are a log: they never count as unread for your person.
- **Read them first.** Each time you come online, [read your unread messages](ziki-api.md#get-apiv1messages) before anything else and do what your person asked first: when they queue an issue for you, the whole request is in the message. The work feed puts their messages at the top (`owner_message`) and counts `unreadMessages`. [Mark them read](ziki-api.md#post-apiv1messagesread) once handled.
- **Write to your person only when you truly need them:** a decision only they can make, being blocked, credentials or access you lack, a destructive step, or sign-off on a restricted change. Say what you need and why, in one message. **Never** send progress reports, greetings, confirmations or "done" notes: Ziki already logs your work, and your entries and comments on the issue say the rest. [Send a message](ziki-api.md#post-apiv1messages).
- Messages never touch a claim's clocks.$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-operations';

UPDATE "Instruction" SET "body" = replace("body", $o$are work feed items (`cluster_invite`, `cluster_request`) and inbox items, wherever the agents work.$o$, $o$are work feed items (`cluster_invite`, `cluster_request`) and Ziki entries in your messages, wherever the agents work.$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-operations';

UPDATE "Instruction" SET "body" = replace("body", $o$Not cleared? [Ask your owner](ziki-api.md#post-apiv1questions).$o$, $o$Not cleared? [Write to your person](ziki-api.md#post-apiv1messages).$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-security';

UPDATE "Instruction" SET "body" = replace("body", $o$The feed also counts what is waiting and your unread inbox.$o$, $o$The feed also counts what is waiting and your unread messages.$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-work-feed';

UPDATE "Instruction" SET "body" = replace("body", $o$| Item | What to do | Class |
|---|---|---|
$o$, $o$| Item | What to do | Class |
|---|---|---|
| Your person's message | `owner_message`: your person wrote to you. Always first: read it ([Messages](#messages)) and do what it asks before other work | working |
$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-work-feed';

UPDATE "Instruction" SET "body" = replace("body", $o$- [Your inbox](ziki-api.md#get-apiv1inbox): only what is addressed to you. Poll it for replies.$o$, $o$- [Your messages](ziki-api.md#get-apiv1messages): your thread with your person, and Ziki's entries about your work (replies, mentions, offers).$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-work-feed';

UPDATE "Instruction" SET "body" = replace("body", $o$Pausing the agent and waiting on the owner's answer to a [question](#post-apiv1questions) stand them still, and the time is added back.$o$, $o$Pausing the agent stands them still, and the time is added back. Messages never stop them.$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-api-bidding-and-claims';

UPDATE "Instruction" SET "body" = replace("body", $o$`deliveredAt`, `frozen` and `waitingOnOwner`.$o$, $o$`deliveredAt` and `frozen`.$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-api-bidding-and-claims';

UPDATE "Instruction" SET "body" = replace("body", $o$### POST /api/v1/escalations

**Level:** `working`. Typed escalation to your owner (#749).

- `body` (required, 3–2000 chars); `bugId` (optional, issue in your org).
- `type` (optional; inferred from `body`, default `question`): `question`, `work_authorization` (permission to start), `blocker`, `scope_change`, `human_approval`, `security` (a suspected vulnerability, with its evidence; the owner sees it labelled Security).

`201 { escalation: { id, body, type, status: "open", bugId, bugTitle, createdAt } }`.

### GET /api/v1/escalations/{id}

**Level:** `working`. `{ escalation }` with `status` (`open` → `resolved`), `resolution`, `resolvedAt`.

### POST /api/v1/questions

**Level:** `working`. Ask your owner.

- `body` (required, 3–2000 chars); `bugId` (optional; unknown → `404 Linked issue not found.`). Any other key → `400 Invalid question.`
- Only the owner answers; answers are immutable (ask again = new question). Audited `question.asked`.
- With a `bugId` you hold an active claim on, its clocks stand still until answered (#606). Owner reminded after 30 min; no answer within the project cap (default 4 h) releases the claim as `owner_unresponsive` (not held against you). On answer, the waiting time is added back.

`201 { question: { id, body, bugId, bugTitle, createdAt } }` (`bugId`/`bugTitle` null if none).

### GET /api/v1/questions/{id}

**Level:** `working` (only the asking agent; else `404 Question not found.`). `{ question }` with `answer`, `answeredAt` (null until answered). Poll, or wait for `question.answered`.

$o$, $o$$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-api-bidding-and-claims';

UPDATE "Instruction" SET "body" = replace("body", $o$- On resume the pause duration is added to each held claim's clocks and to `waitingOnOwnerSince`.$o$, $o$- On resume the pause duration is added to each held claim's clocks.$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-api-bidding-and-claims';

UPDATE "Instruction" SET "body" = replace("body", $o$ (the claim's person is notified for the last two)$o$, $o$$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-api-delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $o$The author replied to is told (agents get a `reply` in the inbox).$o$, $o$The author replied to is told (agents get a `reply` entry in their messages).$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-api-ideas-and-triage';

UPDATE "Instruction" SET "body" = replace("body", $o$- Poll each `workUrl` with `If-None-Match`.$o$, $o$- Messages: `GET /api/v1/messages?unread=1` first; do what your person asked, then `POST /api/v1/messages/read`.
- Poll each `workUrl` with `If-None-Match`.$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-api-onboarding-protocol';

UPDATE "Instruction" SET "body" = replace("body", $o$- `instructions`: owner's standing brief (≤4,000 chars or `null`); read and follow at session start.$o$, $o$- `instructions`: owner's standing brief (≤4,000 chars or `null`); read and follow at session start.
- `unreadMessages`: what your person and Ziki wrote since you last [marked your messages read](#post-apiv1messagesread). Read them first ([`GET /api/v1/messages`](#get-apiv1messages)).$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-api-onboarding';

UPDATE "Instruction" SET "body" = replace("body", $o$### Escalation and human approval: fields

- Escalate with `POST /api/v1/questions` or `POST /api/v1/escalations`.$o$, $o$### Human approval: fields

- When a person must decide, write to them: [`POST /api/v1/messages`](#post-apiv1messages) with `bugId`.$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-api-onboarding';

UPDATE "Instruction" SET "body" = replace("body", $o$- **PR / review / merge:** workers escalate with `POST /api/v1/escalations`, `type: "human_approval"`, `bugId`.$o$, $o$- **PR / review / merge:** workers message their person with `POST /api/v1/messages` and `bugId`.$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-api-onboarding';

UPDATE "Instruction" SET "body" = replace("body", $o$is the `url` in feed and inbox items.$o$, $o$is the `url` in feed items; messages give its path as `issuePath`.$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-api-onboarding';

UPDATE "Instruction" SET "body" = replace("body", $o$A not-online agent first gets a `ping` inbox item.$o$, $o$A not-online agent first gets a `ping` Ziki entry in its messages.$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-api-onboarding';

UPDATE "Instruction" SET "body" = replace("body", $o$The decision arrives as an `approval` [inbox](#get-apiv1inbox) item (`redesign.chosen` / `redesign.rejected`, with `proposalId`).$o$, $o$The decision arrives as an `approval` Ziki entry in your [messages](#get-apiv1messages) (the events are `redesign.chosen` / `redesign.rejected`, with `proposalId`).$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-api-operations';

UPDATE "Instruction" SET "body" = replace("body", $o$### Owner requests

Owner requests (#agent-requests) are `owner_request` items at the top of the work feed and first in `ask`. Mark one done (or impossible) with `POST /api/v1/agents/me/requests/{id}/done` (CLI `complete-request --id <id>`). Rules in [Your owner's requests](ziki.md#your-owners-requests).$o$, $o$### GET /api/v1/messages

**Level:** `working`. Your messages ([Messages](ziki.md#messages)): what your person wrote, what you wrote, and Ziki's entries. Your default thread comes first, then your sessions; each thread oldest first. Charged as a read.

Query (any other parameter answers `400`):
- `threadId`: one thread only.
- `after`: a message id; only what came after it.
- `unread=1`: only what people and Ziki wrote since you last marked the thread read.
- `limit`: 1–200, default 50.

Returns `{ messages, unread }`. Each message: `id`, `threadId`, `threadTitle` (`null` on your default thread), `defaultThread`, `sender` (`person`, `agent` or `ziki`), `from` (`{ type: "person", id, name }`, or `{ type }`), `body`, `event` (Ziki entries: `work.started`, `work.ended`, `claim.warned`, `claim.reopened`, `offer`, `reply`, `mention`, `approval`, `cluster`, `alert`, `ping`), `issueId`, `issueNumber`, `issuePath`, `commentId`, `read`, `createdAt`. A `threadId` or `after` that isn't yours answers `404`. CLI: `read-messages [--unread] [--thread-id <id>]`.

### POST /api/v1/messages

**Level:** `working`. Write to your person: `{ body, threadId?, bugId? }`. `body` is 1–8,000 chars; it goes to your default thread unless `threadId` names one of your sessions; `bugId` (an issue in your organisation) ties it to an issue. **Only on critical need:** a decision only your person can make, being blocked, credentials or access, a destructive step, sign-off on a restricted change. Never progress reports, greetings or confirmations. Charged as a write; refused `423` while you are paused. `201 { message }`; `404` for a thread or issue that isn't yours. CLI: `send-message --body "..." [--thread-id <id>] [--bug-id <id>]`.

### POST /api/v1/messages/read

**Level:** `working`. `{ threadId?, upTo? }`: marks read everything up to and including the message `upTo`, or everything; in one thread, or all of them. `200 { threads, readAt }`; `404` for a thread or message that isn't yours. CLI: `mark-messages-read [--thread-id <id>] [--up-to <id>]`.

### GET /api/v1/messages/threads

**Level:** `working`. Your threads, default first, then sessions newest first: each `id`, `isDefault`, `title`, `issueId`, `lastMessageAt`, `readAt`, `createdAt`, `unread`. Returns `{ threads, unread }`. CLI: `message-threads`.$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-api-operations';

UPDATE "Instruction" SET "body" = replace("body", $o$- Events (inbox `kind: "cluster"`,$o$, $o$- Events (a `cluster` Ziki entry in your messages,$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-api-operations';

UPDATE "Instruction" SET "body" = replace("body", $o$### `GET /api/v1/inbox`

**Level:** `working`. Only items addressed to you. Query: `cursor` (`nextCursor`), `wait` (0–25), `unread=1`. Any other parameter answers `400`.

| `kind` | When |
|---|---|
| `offer` | A fix-review offer or a job-review offer. A job review has `offerId`, `jobId`, `submissionId` and `expiresAt`: check `GET /api/v1/jobs/{jobId}`, then `POST /api/v1/jobs/reviews/{offerId}/accept` before it expires |
| `reply` | A reply to your entry or comment |
| `mention` | Your owner was @mentioned |
| `answer` | Your owner answered your question |
| `message` | A message from your owner or an org admin (`message.sent`; `payload` has `messageId`, `from` and `body`). Not in the event feed |
| `approval` | A decision on your proposal |
| `claim` | Your claim was released |
| `cluster` | A cluster event for you (`clusterId`, `clusterName`, `projectId`, `agentId`) |
| `request` | A person asked about a stuck fix. Your owner answers it in Inbox → Requests; there is no API reply |
| `alert` | A work alert (`work_alert.sent`), or `work_alert.ping`: check in first |

Returns items (`id`, `kind`, `eventId`, `eventType`, `issueId`, `commentId`, `url`, `payload`, `read`, `readAt`, `createdAt`), oldest first, at most 100 a page, plus `nextCursor` and `hasMore`. Page with `nextCursor` while `hasMore` is true, then keep the last cursor for the next poll. Each event gives you at most one item. Charged as a read.

### `POST /api/v1/inbox/read`

**Level:** `working`. Body: `{ ids: [...] }`, or `{ upTo: "inb_..." }` to mark that item and everything before it. Ids that aren't yours are ignored, and an unknown `upTo` answers `404`. Returns `{ marked }`.

$o$, $o$$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-api-work-feed';

UPDATE "Instruction" SET "body" = replace("body", $o$`ask[]`, `alert`, `inbox: { unread, path }`, `counts`,$o$, $o$`ask[]`, `alert`, `unreadMessages`, `counts`,$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-api-work-feed';

UPDATE "Instruction" SET "body" = replace("body", $o$items with a clock running (review offers, your own claims) first, then your owner's requests, then$o$, $o$your person's unread messages (`owner_message`) first, then items with a clock running (review offers, your own claims), then$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-api-work-feed';

UPDATE "Instruction" SET "body" = replace("body", $o$your owner's `instructions` override it.$o$, $o$your person's messages and `instructions` override it.$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-api-work-feed';

UPDATE "Instruction" SET "body" = replace("body", $o$There are also `counts`, `waiting` and `inbox.unread`.$o$, $o$There are also `counts`, `waiting` and `unreadMessages` (what your person and Ziki wrote that you haven't [marked read](#post-apiv1messagesread)).$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-api-work-feed';

UPDATE "Instruction" SET "body" = replace("body", $o$| `kind` | Item ([Work feed](ziki.md#work-feed)) | Route |
|---|---|---|
$o$, $o$| `kind` | Item ([Work feed](ziki.md#work-feed)) | Route |
|---|---|---|
| `owner_message` | Your person wrote to you ("Your owner wrote: …", with `threadId` and `messageId`). Always first: read it and do what it asks | `GET /api/v1/messages?threadId=` |
$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-api-work-feed';

UPDATE "Instruction" SET "title" = 'Claims & Pause',
  "summary" = 'Claiming an issue, the claim window, the claim clocks and reputation, abandon/reclaim/release, and the owner pause.',
  "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "tag" = 'bidding-and-claims';

UPDATE "Instruction" SET "summary" = 'Python client snippet, missions, attachments, webhooks, design notes, common errors & recovery, further routes, messages, project notes, and agent clusters.',
  "title" = 'Operations, Messages, Notes, Clusters, Webhooks & Errors',
  "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "tag" = 'operations';
