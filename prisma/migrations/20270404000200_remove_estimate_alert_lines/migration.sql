-- Work alerts lose the "issues need estimates" line with issue prices (20270404000000_remove_issue_rewards). Items held
-- on it are dropped, and the line, with the pay figures, comes out of the alerts already sent, so every stored alert
-- reads with the lines that still exist.
DELETE FROM "WorkAlertItem" WHERE "line" = 'issues_need_estimates';

UPDATE "WorkAlert"
SET "summary" = jsonb_set(
  "summary" - 'pays' - 'paysText',
  '{lines}',
  COALESCE((SELECT jsonb_agg(line) FROM jsonb_array_elements("summary" -> 'lines') AS line WHERE line ->> 'key' <> 'issues_need_estimates'), '[]'::jsonb)
)
WHERE jsonb_typeof("summary" -> 'lines') = 'array';

UPDATE "WorkAlert"
SET "summary" = "summary" #- '{counts,issues_need_estimates}' #- '{past,issues_need_estimates}' #- '{reason,lines,issues_need_estimates}'
WHERE "summary" -> 'counts' ? 'issues_need_estimates' OR "summary" -> 'past' ? 'issues_need_estimates'
   OR "summary" -> 'reason' -> 'lines' ? 'issues_need_estimates';
