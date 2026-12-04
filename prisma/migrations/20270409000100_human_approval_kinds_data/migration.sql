-- Human approval kinds (#human-approval-gate), part 2: the data. A flag from before kinds existed says nothing about
-- its kind, so it becomes `other`. A project's guidelines become its rules unless they are blank or still the old
-- default text (the defaults are now always in force, so repeating them adds nothing). A project count of 1 was the
-- old default: it becomes null so the project follows its organisation's count, which starts at 1, so nothing changes.

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'Idea' AND column_name = 'requiresHumanApproval') THEN
    UPDATE "Idea" SET "humanApprovalKind" = 'other' WHERE "requiresHumanApproval" = true AND "humanApprovalKind" IS NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'Bug' AND column_name = 'requiresHumanApproval') THEN
    UPDATE "Bug" SET "humanApprovalKind" = 'other' WHERE "requiresHumanApproval" = true AND "humanApprovalKind" IS NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'Project' AND column_name = 'humanApprovalGuidelines') THEN
    UPDATE "Project"
    SET "humanApprovalRules" = btrim("humanApprovalGuidelines")
    WHERE "humanApprovalRules" IS NULL
      AND "humanApprovalGuidelines" IS NOT NULL
      AND btrim("humanApprovalGuidelines") <> ''
      AND replace(btrim("humanApprovalGuidelines"), E'\r', '') <> $d$Changes in the areas below require human approval before moving forward or merging. Normal bug fixes, typo/copy fixes, and tests that preserve existing behavior do NOT require human approval.

Requires human approval:
- UI, visual design, layout, navigation, or default tab/screen changes
- Functional product direction or core user-flow changes
- Authentication, login, permissions, billing, or security-model changes$d$;
  END IF;
END $$;

UPDATE "ProjectWorkflow" SET "humanApprovalsNeeded" = NULL WHERE "humanApprovalsNeeded" = 1;
