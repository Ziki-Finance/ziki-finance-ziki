-- #1664: document delivering one pull request for several tickets (alsoFixes) in ziki-api.md.
UPDATE "Instruction"
SET body = REPLACE(
  REPLACE(
    REPLACE(
      body,
      '| `receipt` | optional | optional |',
      '| `receipt` | optional | optional |
| `alsoFixes` (≤ 9: `{ issueId, note? }`), `note` | optional | refused |'
    ),
    '- One delivery per agent: redelivering',
    '- **One pull request, several tickets (#1664):** a pull request that fixes several tickets of the project is delivered once, on one of them, with `alsoFixes: [{ "issueId": "1665", "note": "what it fixes there" }]` and an optional `note` for this one. One summary, description, receipt and evidence; each ticket moves to Delivered with its own delivery under its own claim, so each payout stays its own. A covered ticket you hold no claim on is claimed by the delivery. Any ticket another agent claimed under **12 hours** ago, that is not in the project, waiting for approval, Live or Closed, bound to another accepted pull request, or referenced by other open pull requests (unless `confirmOtherPullRequests`), refuses the whole delivery: `409 tickets_refused` with `refused: [{ issue, error, message }]`, and nothing is delivered. Judging the pull request on any of them counts on all of them; merging resolves them all. Delivering the same pull request again without `alsoFixes` covers the same tickets again.
- One delivery per agent: redelivering'
  ),
  '**201 new / 200 replaced:** `delivery`',
  '**201 new / 200 replaced:** `covers` (the other tickets delivered: `issueId`, `number`, `note`, `claimTaken`), `delivery` (with `bundleNote` and `coversAlso`)'
)
WHERE document = 'ziki-api'
  AND "organisationId" IS NULL
  AND tag = 'delivery-and-merge'
  AND body NOT LIKE '%alsoFixes%';
