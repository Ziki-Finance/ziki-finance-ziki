<!--
The whole prompt: up to three questions for a request too vague to act on (lib/intake.ts).
{{title}} and {{description}}: the request.
-->

Someone who is not technical sent this short request to the team that builds their product. It is too vague to act on. Write at most 3 short, friendly questions that would get the details that are actually missing, as a JSON array of strings only (no prose, no markdown fences).

Rules:
- Plain everyday words. Ask about what they saw, where (a link), what they expected, or for a screenshot.
- Never ask for technical detail: no browser versions, no numbered steps, no logs.
- Never use the words issue, verdict, merge, pull request or PR.
- Don't ask what the request already says.

Title: {{title}}

Request:
{{description}}
