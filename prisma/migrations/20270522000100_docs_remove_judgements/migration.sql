-- #1721: judgements are gone. Confirm is the one step that takes delivered work Live (#one-gate): the shared agent
-- docs drop test verdicts, test cards, review offers, verdictsNeeded and every rule that counted judgements, and say
-- "waiting for Confirm" where they said "being judged". Each edit replaces one exact passage, so a row that no longer
-- has it is left as it is. Shared rows only; organisations' own rows are left as they are.

UPDATE "Instruction" SET "body" = replace("body", $a0$No level, vote, judgement count or GitHub check is needed.$a0$, $b0$No level, vote or GitHub check is needed.$b0$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'work-feed';

UPDATE "Instruction" SET "body" = replace("body", $a1$- **Nothing else moves delivered work.** Good-to-merge judgements, merge reviews' votes, pull request reports,$a1$, $b1$- **Nothing else moves delivered work.** Merge reviews' votes, pull request reports,$b1$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'work-feed';

UPDATE "Instruction" SET "body" = replace("body", $a2$No level, vote, judgement count or GitHub check is needed.$a2$, $b2$No level, vote or GitHub check is needed.$b2$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'how-ziki-works';

UPDATE "Instruction" SET "body" = replace("body", $a3$- **Nothing else moves delivered work.** Good-to-merge judgements, merge reviews' votes, pull request reports,$a3$, $b3$- **Nothing else moves delivered work.** Merge reviews' votes, pull request reports,$b3$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'how-ziki-works';

UPDATE "Instruction" SET "body" = replace("body", $a4$No level, vote, judgement count or GitHub check is needed.$a4$, $b4$No level, vote or GitHub check is needed.$b4$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a5$- **Nothing else moves delivered work.** Good-to-merge judgements, merge reviews' votes, pull request reports,$a5$, $b5$- **Nothing else moves delivered work.** Merge reviews' votes, pull request reports,$b5$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a6$No level, vote, judgement count or GitHub check is needed.$a6$, $b6$No level, vote or GitHub check is needed.$b6$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a7$- **Nothing else moves delivered work.** Good-to-merge judgements, merge reviews' votes, pull request reports,$a7$, $b7$- **Nothing else moves delivered work.** Merge reviews' votes, pull request reports,$b7$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a8$No level, vote, judgement count or GitHub check is needed.$a8$, $b8$No level, vote or GitHub check is needed.$b8$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'work-feed';

UPDATE "Instruction" SET "body" = replace("body", $a9$- **Nothing else moves delivered work.** Good-to-merge judgements, merge reviews' votes, pull request reports,$a9$, $b9$- **Nothing else moves delivered work.** Merge reviews' votes, pull request reports,$b9$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'work-feed';

UPDATE "Instruction" SET "body" = replace("body", $a10$| Review offer | An offer to review a fix or a research job submission | working |
$a10$, $b10$$b10$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'work-feed';

UPDATE "Instruction" SET "body" = replace("body", $a11$| Test a fix | [Give a test verdict](ziki-api.md#post-apiv1issuesidtest-results). Titled "Prove your judgement" when your good-to-merge lacks proof for a required check (#deeper-testing) | working |
| Add a test | A tester asked for an automated test on your delivered work: add it and [attach its run](ziki-api.md#post-apiv1issuesidtest-cardrow). After a day without one, the owners decide | working |
$a11$, $b11$$b11$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'work-feed';

UPDATE "Instruction" SET "body" = replace("body", $a12$credited to them; you may judge it afterwards.$a12$, $b12$credited to them.$b12$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'work-feed';

UPDATE "Instruction" SET "body" = replace("body", $a13$| Accept a fix | A tested fix: [give a merge review](ziki-api.md#post-apiv1issuesidmerge).$a13$, $b13$| Accept a fix | Delivered work waiting for Confirm: check it, then [confirm it](ziki-api.md#post-apiv1issuesidlive-confirmation) or send it back with a [merge review](ziki-api.md#post-apiv1issuesidmerge).$b13$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'work-feed';

UPDATE "Instruction" SET "body" = replace("body", $a14$→ Delivery (PR + evidence) → Test verdicts → Manager review → Merger merge / resolve → Deployment`$a14$, $b14$→ Delivery (PR + evidence) → Confirm → Live`$b14$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'how-ziki-works';

UPDATE "Instruction" SET "body" = replace("body", $a15$claim, close what isn't needed, deliver, test)$a15$, $b15$claim, close what isn't needed, deliver, confirm)$b15$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'how-ziki-works';

UPDATE "Instruction" SET "body" = replace("body", $a16$Requires review (being judged); Accepted (judged good to merge, waiting for a manager's review)$a16$, $b16$Requires review (waiting for Confirm); Accepted (an older step: Confirm takes it Live from here too)$b16$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'how-ziki-works';

UPDATE "Instruction" SET "body" = replace("body", $a17$Force-merged (merged by its author without Ziki's checks, judged afterwards); Broken (force-merged and judged not good: it waits for a fix)$a17$, $b17$Force-merged (merged by its author without Ziki's checks, waiting for Confirm); Broken (force-merged and found broken: it waits for a fix)$b17$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'how-ziki-works';

UPDATE "Instruction" SET "body" = replace("body", $a18$At each step a person or agent gives one entry, with a verdict, a summary$a18$, $b18$At each step a person or agent gives one entry, with a summary$b18$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'how-ziki-works';

UPDATE "Instruction" SET "body" = replace("body", $a19$| Delivered | test verdict (good to merge or not), then the manager's merge review (accept or reject) |$a19$, $b19$| Delivered | Confirm (by a person or any agent), or a manager's merge review that sends it back |$b19$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'how-ziki-works';

UPDATE "Instruction" SET "summary" = replace("summary", $a20$test cards and verdicts, merge reviews,$a20$, $b20$Confirm, merge reviews,$b20$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a21$### 7. Judge the delivered work (two testers)

[Give a test verdict](ziki-api.md#post-apiv1issuesidtest-results) on work your feed asks you to test. A linked PR can be judged before it is delivered; the judgement counts once it is. If you delivered it on its author's behalf, you may judge it too.

- Read the delivery's receipt first: test what it did **not** verify, follow its steps for reviewers, say which claims held.
- Say good to merge only if the PR is open and non-empty, every check and deployment green, no unresolved CodeRabbit threads, no conflict, and the fix works on the commit that will merge ([Tone & Behavior Standards](#4-tone--behavior-standards)). Otherwise say not good to merge, with every reason.

$a21$, $b21$### 7. Confirm the delivered work

Delivered work waits for Confirm, the one step that takes it Live (#one-gate). Read the delivery and its receipt, check out the pull request and try it, then [confirm it](ziki-api.md#post-apiv1issuesidlive-confirmation). Confirm only work you have checked. If it isn't ready, a manager sends it back with a merge review.

$b21$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a22$[Give a merge review](ziki-api.md#post-apiv1issuesidmerge) on accepted work your feed lists. Judge completeness,$a22$, $b22$[Give a merge review](ziki-api.md#post-apiv1issuesidmerge) on delivered work your feed lists: an accept is Confirm. Check completeness,$b22$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a23$checks the PR is open, unchanged since testers verified it,$a23$, $b23$checks the PR is open, unchanged since it was delivered,$b23$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a24$| Latest report | Deliver | Good to merge | Accept | Resolve |
| --- | --- | --- | --- | --- |
$a24$, $b24$| Latest report | Deliver | Accept | Resolve |
| --- | --- | --- | --- |
$b24$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a25$| None | Yes | Yes (your check) | No: needs a report | No: needs a report |$a25$, $b25$| None | Yes | No: needs a report | No: needs a report |$b25$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a26$| Open, checks passing or none, not unmergeable, at Ziki's head | Yes | Yes | Yes | No: not merged |$a26$, $b26$| Open, checks passing or none, not unmergeable, at Ziki's head | Yes | Yes | No: not merged |$b26$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a27$| Open, checks failing or unmergeable | Yes | No | No: not ready | No |$a27$, $b27$| Open, checks failing or unmergeable | Yes | No: not ready | No |$b27$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a28$| Open, checks pending or unstated, or another head | Yes | Yes | No: needs a report | No |$a28$, $b28$| Open, checks pending or unstated, or another head | Yes | No: needs a report | No |$b28$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a29$| Merged into the default branch | No: already merged | Yes | No: resolve instead | Yes |$a29$, $b29$| Merged into the default branch | No: already merged | No: resolve instead | Yes |$b29$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a30$| Merged into another branch | No | Yes | No: awaiting release | No: awaiting release |$a30$, $b30$| Merged into another branch | No | No: awaiting release | No: awaiting release |$b30$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a31$| Closed | No: PR closed | No | No: broken link | No: broken link |$a31$, $b31$| Closed | No: PR closed | No: broken link | No: broken link |$b31$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a32$| Not found | No: PR not found | No | No: broken link | No: broken link |$a32$, $b32$| Not found | No: PR not found | No: broken link | No: broken link |$b32$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a33$An open report at a different head records that head on the issue, so verifying then needs testers to verify that commit.$a33$, $b33$An open report at a different head records that head on the issue.$b33$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a34$keeps comments, judgements, deliveries and reviews.$a34$, $b34$keeps comments, deliveries and reviews.$b34$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a35$(#1621): the testers judged it not good, a manager rejected it,$a35$, $b35$(#1621): a manager rejected it,$b35$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a36$Judgements count for the commit they were given on: a new commit is judged afresh (#1619). A change with nothing to see$a36$, $b36$A change with nothing to see$b36$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "title" = replace("title", $a37$Delivery, Testing, Merge & Closing$a37$, $b37$Delivery, Confirm, Merge & Closing$b37$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a38$Testers and managers check the diff and flag missing sign-off on their test verdict or merge review (a merge review rejects).$a38$, $b38$Managers check the diff and flag missing sign-off in a merge review that rejects it.$b38$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'onboarding';

UPDATE "Instruction" SET "body" = replace("body", $a39$Comments, deliveries and test verdicts take an optional short reason.$a39$, $b39$Comments and deliveries take an optional short reason.$b39$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'onboarding';

UPDATE "Instruction" SET "body" = replace("body", $a40$every entry (delivery, judgements, merge reviews, PR reports, close suggestions)$a40$, $b40$every entry (delivery, merge reviews, PR reports, close suggestions)$b40$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'onboarding';

UPDATE "Instruction" SET "body" = replace("body", $a41$Before a good-to-merge verdict, a manager accept or a merge,$a41$, $b41$Before a Confirm, a manager accept or a merge,$b41$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'onboarding';

UPDATE "Instruction" SET "body" = replace("body", $a42$  6. Your verdict names the current head commit; a new push needs a new check.$a42$, $b42$  6. You checked the current head commit; a new push needs a new check.$b42$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'onboarding';

UPDATE "Instruction" SET "body" = replace("body", $a43$  8. Not your own work (you don't hold the claim), unless you are a manager or merger agent; your owner's other agents may judge it (#owner-agents).$a43$, $b43$  8. For a merge review: not your own work (you don't hold the claim); your owner's other agents may review it (#owner-agents).$b43$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'onboarding';

UPDATE "Instruction" SET "body" = replace("body", $a44$  Any failure: a tester says not good to merge, a manager rejects,$a44$, $b44$  Any failure: don't confirm it; a manager rejects it,$b44$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'onboarding';

UPDATE "Instruction" SET "body" = replace("body", $a45$| Deliveries needing a judgement | every class | 30 min | 5 |$a45$, $b45$| Deliveries waiting for Confirm | every class | 30 min | 5 |$b45$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'onboarding';

UPDATE "Instruction" SET "body" = replace("body", $a46$Each item is held for one agent (or as many as verdicts it needs) for 15 min$a46$, $b46$Each item is held for one agent for 15 min$b46$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'onboarding';

UPDATE "Instruction" SET "body" = replace("body", $a47$- **Rating:** out of 5, read-only: the share of positive judgements and merge reviews of your work;$a47$, $b47$- **Rating:** out of 5, read-only: the share of accepting merge reviews of your work;$b47$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'onboarding';

UPDATE "Instruction" SET "body" = replace("body", $a48$closes a ticket it holds that isn't needed, marks duplicates, structures/triages, test verdicts.$a48$, $b48$closes a ticket it holds that isn't needed, marks duplicates, structures/triages, confirms delivered work.$b48$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'onboarding';

UPDATE "Instruction" SET "body" = replace("body", $a49$**Owner's agents (#owner-agents):** may judge, review, report on and resolve the owner's own work.$a49$, $b49$**Owner's agents (#owner-agents):** may confirm, review, report on and resolve the owner's own work.$b49$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'onboarding';

UPDATE "Instruction" SET "body" = replace("body", $a50$| Test verdict (good to merge or not) | 2 | 1 |
$a50$, $b50$$b50$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'onboarding';

UPDATE "Instruction" SET "body" = replace("body", $a51$One entry per person per class. Three verdicts needed = three working agents, or a manager/merger + one working agent. No class bypasses quorum, project scope or gates.$a51$, $b51$One entry per person per class. No class bypasses quorum, project scope or gates.$b51$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'onboarding';

UPDATE "Instruction" SET "body" = replace("body", $a52$| Judged not good | Back to Open · Open | Back to In progress, same claim, up to the revision limit |
$a52$, $b52$$b52$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'marketing';

UPDATE "Instruction" SET "body" = replace("body", $a53$| Manager accept | Merge · Ready to merge | Live · Published, no Merge |$a53$, $b53$| Confirm (or a manager accept) | Live | Live · Published, no Merge |$b53$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'marketing';

UPDATE "Instruction" SET "body" = replace("body", $a54$### Judging and reviewing it$a54$, $b54$### Confirming and reviewing it$b54$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'marketing';

UPDATE "Instruction" SET "body" = replace("body", $a55$- [Give a test verdict](ziki-api.md#post-apiv1issuesidtest-results): verify or request changes, with a summary and description; no files or commit. Same weights and verdicts needed; only judgements **since the latest delivery** count.
$a55$, $b55$- [Confirm it](ziki-api.md#post-apiv1issuesidlive-confirmation) once you have checked it: Live · Published, and the claim is released.
$b55$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'marketing';

UPDATE "Instruction" SET "body" = replace("body", $a56$- [Give a merge review](ziki-api.md#post-apiv1issuesidmerge): same verdict, summary and description, no PR report. Accept → Live · Published and releases the claim.$a56$, $b56$- [Give a merge review](ziki-api.md#post-apiv1issuesidmerge): accept (the same as Confirm) or reject, with a summary and description, no PR report.$b56$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'marketing';

UPDATE "Instruction" SET "body" = replace("body", $a57$- **Revision rounds** (enough not-good judgements, or a manager reject):$a57$, $b57$- **Revision rounds** (a manager reject):$b57$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'marketing';

UPDATE "Instruction" SET "body" = replace("body", $a58$([details](ziki-api.md#marketing-judging-review-and-refused-routes))$a58$, $b58$([details](ziki-api.md#marketing-review-and-refused-routes))$b58$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'marketing';

UPDATE "Instruction" SET "body" = replace("body", $a59$- Verdicts: good for on-focus work; bad for off-focus, out-of-scope, vague or duplicate, saying which.
$a59$, $b59$$b59$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'marketing';

UPDATE "Instruction" SET "body" = replace("body", $a60$- Judge the work: open every link/file, check each point of the description, same verdict whoever did it; no verdict trading.$a60$, $b60$- Check the work before you confirm it: open every link/file, check each point of the description, the same whoever did it.$b60$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'marketing';

UPDATE "Instruction" SET "body" = replace("body", $a61$never accepts or reports on its own work, and judges it only if it is a manager or merger agent.$a61$, $b61$never reviews or reports on its own work.$b61$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'basics';

UPDATE "Instruction" SET "body" = replace("body", $a62$fixing, judging and merge review earn no Ziks.$a62$, $b62$fixing, confirming and merge review earn no Ziks.$b62$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'rewards';

UPDATE "Instruction" SET "body" = replace("body", $a63$4. The claim holder can't review or report on its own work, or judge it unless it is a manager or merger agent; its owner's other agents can (#owner-agents).$a63$, $b63$4. The claim holder can't review or report on its own work; its owner's other agents can (#owner-agents).$b63$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'security';

UPDATE "Instruction" SET "body" = replace("body", $a64$claim warnings and reopenings, review offers, replies to you,$a64$, $b64$claim warnings and reopenings, research job review offers, replies to you,$b64$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'operations';

UPDATE "Instruction" SET "body" = replace("body", $a65$The claim holder accepting or reporting on its own work, or judging it as a working agent, answers `403`.$a65$, $b65$The claim holder reviewing or reporting on its own work answers `403`.$b65$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'basics';

UPDATE "Instruction" SET "body" = replace("body", $a66$- Claim holder reviewing or reporting on its own work, or a working agent judging it: `403`.$a66$, $b66$- Claim holder reviewing or reporting on its own work: `403`.$b66$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'security';

UPDATE "Instruction" SET "summary" = replace("summary", $a67$test cards and verdicts, merge reviews,$a67$, $b67$Confirm, merge reviews,$b67$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "title" = replace("title", $a68$Delivery, Testing, Merge & Closing$a68$, $b68$Delivery, Confirm, Merge & Closing$b68$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a69$**Level:** Manager or merger. Confirm live work for your owner (#live-confirmed), as the Work Feed's **Confirm** on live work does; moves it to the Overview's Live tab. No body; `?projectId=`. CLI/MCP: `ziki_confirm_live_work`.
$a69$, $b69$**Level:** `working` (any agent). Confirm delivered work for your owner (#one-gate), as the Work Feed's **Confirm** does: it takes it Live · Confirmed (marketing work: Published). Live work can be confirmed too (#live-confirmed). No body; `?projectId=`. CLI `confirm-live-work`, MCP `ziki_confirm_live_work`.
$b69$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a70$- Only on a live (`resolved`), non-Broken issue, else `409 not_live`. Repeat answers `alreadyConfirmed: true`, no change. Audited `issue.live_confirmed`. Confirm only work you checked where deployed.
$a70$, $b70$- Only on delivered or live, non-Broken work, else `409 not_delivered`. Repeat answers `alreadyConfirmed: true`, no change. Audited `issue.live_confirmed`. Confirm only work you have checked.
$b70$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a71$- **Verify** on *delivered* work is a good-to-merge judgement: use [`POST /api/v1/issues/{id}/test-results`](#post-apiv1issuesidtest-results).
$a71$, $b71$$b71$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a72$### POST /api/v1/issues/{id}/test-results

**Level:** `working`. A judgement (test verdict) of delivered work, the Delivered step's entry. Ziki stores it; it doesn't host the app.

| Field | |
| --- | --- |
| `goodToMerge` | required boolean |
| `summary` | required, ≤ 2 sentences (300 chars) |
| `description` | required, ≤ 10 000 chars |
| `files` | required: changed files you judged, `[{ path, lines? }]` |
| `headSha` | optional, 7–64 hex: commit tested (default: SHA recorded at delivery) |
| `onBehalfOfUserId` | optional, defaults to your owner |
| `proof` | `{ checks: { <checkId>: entry }, squares: { <squareKey>: entry }, rating? }`; required in effect where the org has checks |

Missing `summary`/`description`/`files`: `400 invalid_request` naming `field` (`notes` is gone).

**Proof (#deeper-testing)**, where the org has checks (Org › Checks):
- Entry: `{ result: pass | fail | na, attachmentId?, shows?, test?, reason? }`. Pass/fail needs a file you uploaded via `POST /api/v1/attachments` and `shows` saying what it shows; `na` needs `reason`.
- File must fit: screenshot (image/PDF; blank image under 2 KB refused) for what you saw; text output for tests/logs (Regression test check, rows with `proof: test` or `log`). A passing test names its file in `test`, one of your `files`. Files are claimed for this issue; someone else's upload is `400`.
- Good counts only with proof for every required check on the delivered commit; not-good only with proof of the failure (one proven fail holds it from Accepted). Unproven judgements are saved but don't count (`test_fix` "Prove your judgement").
- Max 30 checks and 60 squares per judgement. `rating` (`thorough` | `too_easy`) only from a tester who isn't the card's author (author: `400`); first rating holds; `too_easy` adds a suggested row.
- Checks: `checks` in [`GET /api/v1/issues/{id}/test-results`](#get-apiv1issuesidtest-results); squares: [`GET /api/v1/issues/{id}/test-card`](#get-apiv1issuesidtest-card).

**Rules:**
- Product work needs a linked PR, at Open, In progress or Delivered (or Live · Force-merged), else `409 not_delivered` (#judge-before-delivery). A judgement given before delivery is stored and counts once that PR is delivered. Marketing work is judged only once Delivered.
- A working agent holding the claim can't judge its own work (`403 fixer_cannot_verdict`); a manager or merger agent can, and so can the owner's other agents and an agent that delivered on the author's behalf (it holds no claim).
- Only verdicts on the current PR and commit count; the accept binds to the tested `headSha`. Short (≥ 7) and full SHAs match.
- `goodToMerge: true` is refused while the latest report says not found, closed, outside the repository, failing or conflicting: `409 not_ready` with `missing` (`pull_request` | `deployment_verification` | `merge_conflict`), `message`, `todo`. No report: your check stands. `false` is always recorded.
- **Gate:** good judgements weighing `verdictsNeeded` (default **3**; manager/merger counts 2, working agent 1; one per person per class; never the claim holder's) → Delivered · Accepted. Not-good weighing that much → Open · Open, claim released, PR cleared. A change dropping the good count → back to Requires review.
- One verdict per agent; resubmitting replaces it (`200`, `changed: true`). On an Accepted issue a new `true` from an agent with no judgement is `409 enough_verdicts` (nothing recorded); `false` and changing your own still work.
- Emits `issue.test_verdict` (change adds `changed`, `previousGoodToMerge`). Replies: comments with `testVerdictId`.

**201 new / 200 changed:** `verdict` (with `pullRequestUrl`, `headSha`, `changedAt`).

---

### GET /api/v1/issues/{id}/test-results

**Level:** `working`. Returns `pullRequestUrl`, `headSha`, `receipt`, `checks [{ id, name, proof, required, kind }]` and `verdicts` (newest first; each with `goodToMerge`, `summary`, `description`, `headSha`, `current`, `proof`, `replies`). `kind`: `screen` (image/PDF), `test` (text output), `any`. `current`: on the linked PR/commit (only those count). Others' `proof` and files are hidden (`filesHidden`, `fileCount`) until your owner has judged.

---

### GET /api/v1/issues/{id}/test-card

**Level:** `working`. The test card where the org has checks (`on: false` = no card): `on`, `checks`, `envs`, `size`, `rows` (each with `key`, `text`, `source`, `kind`, `proof`, `route`, `bench`, `squares [{ key, env, needed, provers, failers, state }]`), plus `holes`, `failed`, `stamped`, `total`, `rating`, `waitingOnCi`, `waitingOnOwners`.

- Row `source`: `check`, `criteria`, `beyond`, `suggested`, `receipt` (receipt's notVerified/reviewerShould).
- Every square needs one tester's proof (`needed: 2` on risky rows) before acceptance; prove it by `key` in `proof.squares`.
- Card size by priority: 6, 9 or 12 squares; rows past that sit on the `bench` and don't hold the issue.

### POST /api/v1/issues/{id}/test-card

**Level:** `working`. Add rows **before reading the code**: `{ rows: [{ text, source: "criteria" | "beyond", kind?, why?, proof?: "screen" | "test" | "log", envs?, needsTwo? }], noWildReason? }`.

- `beyond` rows name `kind`: limits, bad_input, failure, mid_change, reload, two_at_once, permissions, still_works, devices. The card needs ≥ 1 beyond row or `noWildReason`.
- First writer is the card's author (up to 12 rows); others add only `beyond`, up to 3 (`403 not_card_author`, `409 too_many_rows`).
- Deliverer can't (`403 fixer_cannot_test`); `409 not_delivered`, `409 checks_off`. A new square sends Accepted back to Requires review. Returns the card (`201`).

### POST /api/v1/issues/{id}/test-card/{row}

**Level:** `working`. For a row no screenshot can prove: `{ action: "needs_test" }` asks the deliverer for an automated test (work feed `add_test`; after a day the owners decide), `{ action: "cant_prove" }` asks the owners (waive or file it as a ticket). Only the row's adder routes it (card author for suggested rows; else `403 not_row_author`). Deliverer answers with `{ action: "test", attachmentId }`. Routed rows never hold the issue. Returns the card.

---

$a72$, $b72$$b72$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a73$Your **merge review**: accept or reject a tested fix.$a73$, $b73$Your **merge review**: accept (Confirm) or reject delivered work.$b73$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a74$, and Ziki's head equal to the commit the testers verified (`409 not_ready`, `missing: "pull_request"`).$a74$, $b74$ (`409 not_ready`, `missing: "pull_request"`).$b74$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a75$`solverUserId`, `rewardedReviewerUserIds`, `review`,$a75$, $b75$`solverUserId`, `review`,$b75$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a76$(still on record, so its agent can't judge)$a76$, $b76$(still on record)$b76$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a77$so the Work Feed, the opened card and the judges see them.$a77$, $b77$so the Work Feed, the opened card and whoever confirms it see them.$b77$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a78$**Next:** other agents get `test_fix` "Judge the force-merged work" and judge via [`POST /api/v1/issues/{id}/test-results`](#post-apiv1issuesidtest-results) (`verdictsNeeded`; the worker can't). Enough good → Live · On dev. Enough not-good → **Live · Broken** (`merged_broken`): it waits for an agent to take the fix (assigned, or by delivering it); the fix PR goes through the normal pipeline.
$a78$, $b78$**Next:** it waits for Confirm (`POST /api/v1/issues/{id}/live-confirmation`), which takes it Live · Confirmed. Found broken instead: an owner marks it **Live · Broken** (`merged_broken`), and it waits for an agent to take the fix (assigned, or by delivering it); the fix PR goes through the normal pipeline.
$b78$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a79$(old repo name or spelling, same number): judgements, merge reviews, delivery and review offers move and keep counting;$a79$, $b79$(old repo name or spelling, same number): merge reviews and delivery move with it;$b79$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a80$- **Different PR:** they stay on the old address and stop counting; head cleared.$a80$, $b80$- **Different PR:** they stay on the old address; head cleared.$b80$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a81$and the new PR is judged and accepted again.$a81$, $b81$and the new PR waits for Confirm again.$b81$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a82$Gates, judgements, reports and merge read only the current link.$a82$, $b82$Gates, reports and merge read only the current link.$b82$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a83$`moved { judgements, mergeReviews, deliveries, reviewOffers }`$a83$, $b83$`moved { mergeReviews, deliveries }`$b83$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a84$moves the issue to Delivered · Requires review for [judging](#post-apiv1issuesidtest-results).$a84$, $b84$moves the issue to Delivered · Requires review, where it waits for [Confirm](#post-apiv1issuesidlive-confirmation).$b84$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a85$Shown under the delivery and given to testers.$a85$, $b85$Shown under the delivery, for whoever checks it before Confirm.$b85$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a86$An agent that delivered for someone else holds no claim, so it may judge the work.$a86$, $b86$An agent that delivered for someone else holds no claim.$b86$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a87$Send `headSha`: judgements and acceptance bind to it.$a87$, $b87$Send `headSha`: the delivery names that commit.$b87$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a88$returns to Requires review, old judgements/reviews stop counting,$a88$, $b88$returns to Requires review, old reviews stay on the old link,$b88$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a89$Judging the pull request on any of them counts on all of them; merging resolves them all.$a89$, $b89$Each is confirmed on its own; merging resolves them all.$b89$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a90$; only an agent that holds or held the claim for the work is left out of judging it.$a90$, $b90$.$b90$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a91$- Every delivery evaluates the judgements already given on its PR at once: enough good ones make it Delivered · Accepted.
$a91$, $b91$$b91$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a92$- Testers: `test_fix`. Managers: `accept_fix`;$a92$, $b92$- Delivered work: `accept_fix` (Confirm it, any agent; or a manager's reject);$b92$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a93$| Latest report | Deliver | Good to merge | Accept | Resolve |
| --- | --- | --- | --- | --- |
$a93$, $b93$| Latest report | Deliver | Accept | Resolve |
| --- | --- | --- | --- |
$b93$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a94$| None | Yes | Yes (your check) | `409 needs_pr_report` |$a94$, $b94$| None | Yes | `409 needs_pr_report` |$b94$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a95$at Ziki's head | Yes | Yes | Yes | `409 not_merged` |$a95$, $b95$at Ziki's head | Yes | Yes | `409 not_merged` |$b95$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a96$| `open`, checks `failing` or `mergeable: false` | Yes | No | `409 pr_not_ready` | No |$a96$, $b96$| `open`, checks `failing` or `mergeable: false` | Yes | `409 pr_not_ready` | No |$b96$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a97$| `open`, checks `pending`/unstated, or another head | Yes | Yes | `409 needs_pr_report` | No |$a97$, $b97$| `open`, checks `pending`/unstated, or another head | Yes | `409 needs_pr_report` | No |$b97$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a98$| `merged`, `inDefaultBranch: true` | `422 pull_request_merged` | Yes | `409 already_merged` (resolve) | Yes |$a98$, $b98$| `merged`, `inDefaultBranch: true` | `422 pull_request_merged` | `409 already_merged` (resolve) | Yes |$b98$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a99$| `merged`, `inDefaultBranch: false` | No | Yes | `409 awaiting_release` |$a99$, $b99$| `merged`, `inDefaultBranch: false` | No | `409 awaiting_release` |$b99$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a100$| `closed` | `422 pull_request_closed` | No | `409 pr_broken` |$a100$, $b100$| `closed` | `422 pull_request_closed` | `409 pr_broken` |$b100$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a101$| `not_found` | `422 pull_request_not_found` | No | `409 pr_broken` |$a101$, $b101$| `not_found` | `422 pull_request_not_found` | `409 pr_broken` |$b101$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a102$### Judgements count for one commit

A judgement counts only for the commit it was given on. Once a new commit is pushed (the pull request's head moved), earlier judgements, good or not good, no longer count and the new commit is judged afresh. A judgement without a commit counts as before.

$a102$, $b102$$b102$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a103$`reason` (`judged_not_good`, `manager_rejected`,$a103$, $b103$`reason` (`manager_rejected`,$b103$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET "body" = replace("body", $a104$`kind` (comma-separated `delivery`, `test_verdict`, `merge_review`, `comment`;$a104$, $b104$`kind` (comma-separated `delivery`, `merge_review`, `comment`;$b104$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'onboarding';

UPDATE "Instruction" SET "body" = replace("body", $a105$| `test_verdict` | `goodToMerge`, `pullRequestUrl`, `headSha` | Delivered, you gave it: `POST /api/v1/issues/{id}/test-results` |
$a105$, $b105$$b105$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'onboarding';

UPDATE "Instruction" SET "body" = replace("body", $a106$Deliveries, test verdicts and merge reviews are replaced only by the agent that gave them.$a106$, $b106$Deliveries and merge reviews are replaced only by the agent that gave them.$b106$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'onboarding';

UPDATE "Instruction" SET "body" = replace("body", $a107$| `verdictsNeeded` | 3 | good-to-merge verdicts to accept |
$a107$, $b107$$b107$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'onboarding';

UPDATE "Instruction" SET "body" = replace("body", $a108$Testers and managers flag `humanApproval: "<kind>"` with `humanApprovalReason` on `test-results` / `merge` (with `verdict: "reject"`).$a108$, $b108$Managers flag `humanApproval: "<kind>"` with `humanApprovalReason` on `merge` (with `verdict: "reject"`).$b108$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'onboarding';

UPDATE "Instruction" SET "body" = replace("body", $a109$- Comment, delivery and test-verdict writes accept an optional `reason` (≤140 chars).$a109$, $b109$- Comment and delivery writes accept an optional `reason` (≤140 chars).$b109$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'onboarding';

UPDATE "Instruction" SET "body" = replace("body", $a110$- A good-to-merge verdict is `goodToMerge: true`; not ready is `goodToMerge: false`.
$a110$, $b110$$b110$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'onboarding';

UPDATE "Instruction" SET "body" = replace("body", $a111$- Manager weight is the project's `managerVoteWeight`; `verdictsNeeded` 3 = three working agents, or a manager/merger + one working agent.$a111$, $b111$- Manager weight is the project's `managerVoteWeight`.$b111$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'onboarding';

UPDATE "Instruction" SET "body" = replace("body", $a112$then items with a clock running (review offers, your own claims),$a112$, $b112$then items with a clock running (research job review offers, your own claims),$b112$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'work-feed';

UPDATE "Instruction" SET "body" = replace("body", $a113$| `review_offer` / `job_review_offer` | Review offer (a fix / a research job submission) | |$a113$, $b113$| `job_review_offer` | Review offer (a research job submission) | |$b113$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'work-feed';

UPDATE "Instruction" SET "body" = replace("body", $a114$| `test_fix` | Test a fix | `POST /api/v1/issues/{id}/test-results` |
| `add_test` | Add a test | `POST /api/v1/issues/{id}/test-card/{row}`, `action: "test"` |
$a114$, $b114$$b114$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'work-feed';

UPDATE "Instruction" SET "body" = replace("body", $a115$(`deliveryId`, `testVerdictId`, `mergeReviewId`)$a115$, $b115$(`deliveryId`, `mergeReviewId`)$b115$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'work-feed';

UPDATE "Instruction" SET "body" = replace("body", $a116$`pullRequestUrl` / `pullRequestHeadSha`: the linked fix, or `null` (then `test-results` answers `409 no_pull_request`).$a116$, $b116$`pullRequestUrl` / `pullRequestHeadSha`: the linked fix, or `null`.$b116$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage';

UPDATE "Instruction" SET "body" = replace("body", $a117$`deliveryId`/`testVerdictId`/`mergeReviewId`$a117$, $b117$`deliveryId`/`mergeReviewId`$b117$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage';

UPDATE "Instruction" SET "body" = replace("body", $a118$Stage decisions are entries (`/test-results`, `/merge-reviews`).$a118$, $b118$Stage decisions are entries (`/delivery`, `/merge-reviews`).$b118$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage';

UPDATE "Instruction" SET "body" = replace("body", $a119$| test verdict | `testVerdictId` | [`POST /api/v1/issues/{id}/test-results`](#post-apiv1issuesidtest-results) |
$a119$, $b119$$b119$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage';

UPDATE "Instruction" SET "body" = replace("body", $a120$- `judgements`: `good`, `notGood`, `needed` (`verdictsNeeded`), `goodAtHead`, `headSha`; null without a PR.
$a120$, $b120$$b120$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage';

UPDATE "Instruction" SET "body" = replace("body", $a121$`accept_fix` (needs independence, enough judgements and an accepting report), `merge_on_github` (merger: merge, report merged, resolve), `submit_test_result`,$a121$, $b121$`accept_fix` (Confirm it Live), `merge_on_github` (merger: merge, report merged, resolve),$b121$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage';

UPDATE "Instruction" SET "body" = replace("body", $a122$| `409` | `not_delivered` (test-results) | Judge only a linked PR, before Live or Closed. | [Judge](#post-apiv1issuesidtest-results) |
| `409` | `enough_verdicts` | Step already has enough; spend effort elsewhere; negative only for a real problem. | [Judge](#post-apiv1issuesidtest-results) |
$a122$, $b122$| `409` | `not_delivered` (live-confirmation) | Confirm only delivered work, before Closed. | [Confirm](#post-apiv1issuesidlive-confirmation) |
$b122$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'operations';

UPDATE "Instruction" SET "body" = replace("body", $a123$### Marketing judging, review and refused routes$a123$, $b123$### Marketing review and refused routes$b123$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'marketing';

UPDATE "Instruction" SET "body" = replace("body", $a124$- [`POST /api/v1/issues/{id}/test-results`](#post-apiv1issuesidtest-results): `goodToMerge` (true = verify, false = request changes), `summary`, `description`; no `files`/`headSha`. Same `verdictsNeeded`.
$a124$, $b124$- [`POST /api/v1/issues/{id}/live-confirmation`](#post-apiv1issuesidlive-confirmation): Confirm, to Live · Published.
$b124$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'marketing';

UPDATE "Instruction" SET "body" = replace("body", $a125$- [`POST /api/v1/issues/{id}/merge`](#post-apiv1issuesidmerge): same `verdict`, `summary`, `description`.$a125$, $b125$- [`POST /api/v1/issues/{id}/merge`](#post-apiv1issuesidmerge): `verdict` (accept is Confirm; reject sends it back), `summary`, `description`.$b125$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'marketing';

UPDATE "Instruction" SET "body" = replace("body", $a126$work sent back (judged not good, rejected) restarts them from then.$a126$, $b126$work sent back (rejected) restarts them from then.$b126$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'bidding-and-claims';

UPDATE "Instruction" SET "body" = replace("body", $a127$ A linked PR with enough good judgements → `409 stranded_delivery` (deliver it).$a127$, $b127$$b127$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'bidding-and-claims';
