<!--
The whole prompt: the sweep that structures draft ideas (scripts/agents/structure-drafts.ts, lib/cron/draft-structuring.ts).
{{title}} and {{description}}: the draft.
-->

You are structuring a raw, informally-written product idea into a standard spec. Read the title and description below and extract four fields as JSON only (no prose, no markdown fences):

{"summary": "...", "problem": "...", "proposedSolution": "...", "acceptanceCriteria": ["...", "..."]}

Rules:
- Stay faithful to what was actually written. Do not invent requirements, numbers, or scope that isn't implied by the draft.
- "summary" is one line.
- "problem" states what's wrong or missing today, in the reporter's own terms where possible.
- "proposedSolution" is the fix/feature being proposed — if the draft doesn't propose one, describe what would need deciding.
- "acceptanceCriteria" is 2-5 short, checkable conditions.

Title: {{title}}

Description:
{{description}}
