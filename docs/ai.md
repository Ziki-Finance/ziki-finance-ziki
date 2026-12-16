# AI in Ziki (#ai)

Ziki calls an AI model in only one way: `lib/ai.ts`. These rules are binding for every change, and for every LLM or
agent writing code here. A change that breaks one is wrong even if it passes the tests.

They exist because of 15 December 2026: a scheduled fallback did security-check parts with Ziki's Claude key every
minute, retried failed parts without limit, and was charged to no organisation. It spent about $30 in a day while
Ziki's own usage page showed under a dollar.

## The rules

1. **One gateway.** Every model call goes through `lib/ai.ts`:
   - `askClaude` for an answer in a set shape (a zod schema);
   - `claudeTurn` for one turn of a conversation with tools (the assistants);
   - `askOpenRouter` for OpenRouter (Jev's ticket review, Whisper's transcriptions).

   These all go through `callAi`. No other file imports a provider SDK (`@anthropic-ai/sdk`, `openai` and similar),
   calls a provider's address (`api.anthropic.com`, `openrouter.ai/api`, …) or reads an AI key (`ZIKI_CLAUDE_API_KEY`,
   `OPENROUTER_API_KEY`). ESLint refuses all three outside `lib/ai.ts` (`eslint.config.mjs`). A new provider or a new
   kind of call is added to `lib/ai.ts`, never beside it.
2. **Always charged to an organisation.** Every call names `actor: { organisationId, userId?, agentId? }`.
   - Before the call, `callAi` reserves its worst case against that organisation's daily allowance (`lib/llm-budget.ts`,
     #llm-budget). Afterwards it settles what the call used, or releases the reservation when nothing was used.
   - With no organisation, no allowance, no saved price for the model, or no key, there is no call
     (`not_configured`). With the allowance used up there is no call either (`budget_exhausted`).
   - Every call shows on the super admin's LLM usage page. There is no unmetered path.
3. **Only when someone asks, and dated.** Every call passes `requestedAt`: when the person or agent asked for what needs
   it.
   - Take the time once at the entry point (a server action, a route handler, the moment a job is queued, stored in the
     job's payload) and pass it down. Never make up a fresh `new Date()` deep inside a helper.
   - A request more than **12 hours** old (`AI_REQUEST_MAX_AGE_MS`), or dated more than 5 minutes ahead, is refused
     without a call (`stale`).
4. **Nothing scheduled uses AI.** No cron sweep, timer, queue drain or background loop may lead to a model call. Ziki
   never does work by itself: there is no Ziki agent that picks up work nobody took.
   - Work that needs AI runs because a person or agent asked: in their request, or right after it with Next's `after()`.
   - A job that needs AI is run by the request that queued it, never by the platform cron's drain.
5. **One try, then a full failure.** No retries, anywhere.
   - SDK clients have `maxRetries: 0`, and every call has a fixed timeout (90 s for Claude; each OpenRouter call sets
     its own).
   - A failed call is a final `failed`. Don't loop, re-queue, put work back to "waiting", or "try again next minute".
     The person asks again if they want to.
   - An assistant's steps are each a call, bounded by its fixed `MAX_STEPS`. A failed step ends the run.
6. **Logged, without secrets.** Each call writes one JSON line to the **AI usage log**, apart from the server log:
   - what it records: when, `status` (ok, failed, refused) and `reason`, `purpose`, `where` (the place in Ziki, e.g.
     `marketing.request-split`), provider, model, organisation, user, agent, `requestedAt`, the usage row, tokens and
     cost;
   - what it never records: a key, a prompt or an answer.

   The file is `AI_USAGE_LOG`, else `logs/ai-usage.log` under the server's working directory (in the container,
   `/app/logs/ai-usage.log`; point `AI_USAGE_LOG` at a mounted volume to keep it across deploys). Tests write none unless
   `AI_USAGE_LOG` is set. When the file can't be written, the line goes to stdout prefixed `[ai-usage]`.
7. **Handle every outcome.** `callAi` returns `ok`, `stale`, `not_configured`, `budget_exhausted` or `failed`. A caller
   shows the person a plain message for each and keeps their input (a form is saved as typed). It never falls back to
   another model or another call.

## Adding an AI feature

1. Find the entry point where a person or agent asks, and take `requestedAt` there.
2. Pick the organisation it is charged to, and the user or agent who asked.
3. Call `askClaude`, `claudeTurn` or `askOpenRouter` with a `purpose` (the usage row's label, snake_case) and a `where`
   (dot-separated place in Ziki).
4. Handle every outcome (rule 7).
5. Prompts live in `prompts/*.md` (`lib/prompts.ts`).
6. Tests mock `@/lib/ai`, or the SDK only when they test charging through the real gateway
   (`tests/platform/llm-budget.test.ts`).

## What uses AI today

| Where | Call | Asked by |
| --- | --- | --- |
| Idea structuring (`lib/idea-structuring.ts`) | `askClaude` | The person filing a ticket on the web, or an agent on `POST /api/v1/issues/llm-structured` |
| Voice reports (`lib/jobs/audio.ts`) | `askOpenRouter` (Whisper), then idea structuring | The person who recorded it, run right after their request |
| Jev's ticket review (`lib/jev.ts`, `lib/ticket-review.ts`) | `askOpenRouter` | Filing the ticket |
| Ticket chat (`lib/ticket-plan.ts`) and design feedback replies (`lib/design-acknowledgement.ts`) | `askClaude` | The person writing in the ticket |
| Marketing requests (`lib/marketing/request-split.ts`) | `askClaude` | The person sending the request, or an agent on `POST /api/v1/projects/{id}/marketing/requests` (`lib/marketing/agent-requests.ts`) |
| Marketing and project chat assistants (`lib/marketing/assistant.ts`) | `claudeTurn` | The person chatting |
| Security assistant (`lib/security-checks/assistant.ts`) | `askClaude` | The person chatting |
| Project description draft (`lib/project-description-generation.ts`) | `askClaude` | The owner in project settings |

Security checks use no AI: their parts are the fixed core checklist and their summary is a plain count
(`lib/security-checks/parts.ts`). The follow-up questions on a thin request are fixed too (`lib/intake.ts`).
The laptop security worker (`scripts/security-worker.mjs`) runs its owner's own Claude Code; that is the agent's AI,
not Ziki's.
