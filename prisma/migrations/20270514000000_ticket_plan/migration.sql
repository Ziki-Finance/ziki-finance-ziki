-- CreateTable
CREATE TABLE "TicketPlan" (
    "id" TEXT NOT NULL,
    "bugId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "authorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TicketPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TicketPlanApproval" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TicketPlanApproval_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TicketPlanMessage" (
    "id" TEXT NOT NULL,
    "bugId" TEXT NOT NULL,
    "authorId" TEXT,
    "agentId" TEXT,
    "role" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "planVersion" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TicketPlanMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TicketPlan_bugId_key" ON "TicketPlan"("bugId");

-- CreateIndex
CREATE UNIQUE INDEX "TicketPlanApproval_planId_userId_key" ON "TicketPlanApproval"("planId", "userId");

-- CreateIndex
CREATE INDEX "TicketPlanMessage_bugId_createdAt_idx" ON "TicketPlanMessage"("bugId", "createdAt");

-- AddForeignKey
ALTER TABLE "TicketPlan" ADD CONSTRAINT "TicketPlan_bugId_fkey" FOREIGN KEY ("bugId") REFERENCES "Bug"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketPlan" ADD CONSTRAINT "TicketPlan_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketPlanApproval" ADD CONSTRAINT "TicketPlanApproval_planId_fkey" FOREIGN KEY ("planId") REFERENCES "TicketPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketPlanApproval" ADD CONSTRAINT "TicketPlanApproval_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketPlanMessage" ADD CONSTRAINT "TicketPlanMessage_bugId_fkey" FOREIGN KEY ("bugId") REFERENCES "Bug"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketPlanMessage" ADD CONSTRAINT "TicketPlanMessage_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketPlanMessage" ADD CONSTRAINT "TicketPlanMessage_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "Agent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

