ALTER TABLE "TicketPlanSuggestion"
 ADD COLUMN "zikiReplyToId" TEXT,
 ADD COLUMN "replyPending" BOOLEAN NOT NULL DEFAULT false;
CREATE UNIQUE INDEX "TicketPlanSuggestion_zikiReplyToId_key" ON "TicketPlanSuggestion"("zikiReplyToId");
ALTER TABLE "TicketPlanSuggestion" ADD CONSTRAINT "TicketPlanSuggestion_zikiReplyToId_fkey"
 FOREIGN KEY ("zikiReplyToId") REFERENCES "TicketPlanSuggestion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Older replies were inline. Their only known date is the parent's timestamp.
INSERT INTO "TicketPlanSuggestion" ("id","planId","designId","body","createdAt","zikiReplyToId")
 SELECT 'ziki-' || "id","planId","designId","designAcknowledgement","createdAt","id"
 FROM "TicketPlanSuggestion" WHERE "designAcknowledgement" IS NOT NULL;
ALTER TABLE "TicketPlanSuggestion" DROP COLUMN "designAcknowledgement";

CREATE TABLE "DesignReaction" (
 "suggestionId" TEXT NOT NULL REFERENCES "TicketPlanSuggestion"("id") ON UPDATE CASCADE ON DELETE CASCADE,
 "userId" TEXT NOT NULL REFERENCES "User"("id") ON UPDATE CASCADE ON DELETE CASCADE,
 "emoji" TEXT NOT NULL,
 PRIMARY KEY ("suggestionId","userId","emoji")
);
UPDATE "Instruction" SET "body"=replace("body",
$a$A human design comment can include a Ziki clarification in `acknowledgement`. Read it alongside the original feedback.$a$,
$b$Read feedback by design attachment and version. Ziki replies appear separately with `from: "ziki"` and `replyTo` after the human comment is saved. The normalised coordinates in `arrows` also support rectangle, freehand and text marks via `kind`. Keep filenames stable when replacing the same screen so its earlier discussion links to it.$b$), "updatedAt"=CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document"='ziki-api' AND "tag"='ideas-and-triage';
