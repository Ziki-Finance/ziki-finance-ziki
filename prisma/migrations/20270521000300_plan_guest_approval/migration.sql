-- A guest approves a public plan from its own page with a name ("I approve this plan, go ahead"), without an account.
ALTER TABLE "TicketPlanApproval" ALTER COLUMN "userId" DROP NOT NULL;
ALTER TABLE "TicketPlanApproval" ADD COLUMN "guestName" TEXT;
