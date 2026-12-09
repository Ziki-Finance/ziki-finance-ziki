-- #1655: Ziki now counts a pull request whose head is on the default branch as merged (a fast-forward, or a merge done
-- outside GitHub's button). One background pass re-reads every issue waiting to merge or stuck in Merge · Error, so
-- work merged that way before now is marked merged too.
INSERT INTO "BackgroundJob" ("id", "kind", "key", "payload")
VALUES ('merge-recheck-1655', 'github.merge-recheck', '1655', '{}'::jsonb)
ON CONFLICT DO NOTHING;
