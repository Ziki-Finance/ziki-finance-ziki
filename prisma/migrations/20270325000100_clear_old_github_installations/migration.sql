-- The GitHub App changed to ZikiSync (owned by emerjent, read-only; docs/plans/github-pull-request-sync.md). Its key
-- can't use the old App's installations, so every stored installation except ZikiSync's (187089960) is cleared.
-- Those projects show Not connected and connect again in Project Settings, which stores ZikiSync's installation.
UPDATE "Project" SET "githubInstallationId" = NULL
WHERE "githubInstallationId" IS NOT NULL AND "githubInstallationId" <> '187089960';

UPDATE "ProjectRepository" SET "githubInstallationId" = NULL
WHERE "githubInstallationId" IS NOT NULL AND "githubInstallationId" <> '187089960';
