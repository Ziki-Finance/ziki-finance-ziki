-- #867: a judgement given before the issue was last edited stops counting until its tester judges again.
ALTER TABLE "TestVerdict" ADD COLUMN "supersededAt" TIMESTAMP(3);
