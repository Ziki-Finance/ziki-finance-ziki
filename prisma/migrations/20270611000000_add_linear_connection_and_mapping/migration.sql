-- CreateEnum
CREATE TYPE "LinearAuthType" AS ENUM ('oauth', 'api_key');

-- CreateTable
CREATE TABLE "LinearConnection" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "linearOrgId" TEXT NOT NULL,
    "linearOrgName" TEXT NOT NULL,
    "linearOrgUrlKey" TEXT,
    "authType" "LinearAuthType" NOT NULL DEFAULT 'oauth',
    "accessTokenEncrypted" TEXT NOT NULL,
    "refreshTokenEncrypted" TEXT,
    "tokenExpiresAt" TIMESTAMP(3),
    "scopes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "connectedByUserId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "lastError" TEXT,
    "lastErrorAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LinearConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LinearProjectMapping" (
    "id" TEXT NOT NULL,
    "connectionId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "linearTeamId" TEXT NOT NULL,
    "linearTeamKey" TEXT NOT NULL,
    "linearTeamName" TEXT NOT NULL,
    "linearProjectId" TEXT,
    "linearProjectName" TEXT,
    "scopeKey" TEXT NOT NULL,
    "syncEnabled" BOOLEAN NOT NULL DEFAULT true,
    "syncComments" BOOLEAN NOT NULL DEFAULT true,
    "lastReconciledAt" TIMESTAMP(3),
    "lastSyncError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LinearProjectMapping_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LinearConnection_organisationId_key" ON "LinearConnection"("organisationId");

-- CreateIndex
CREATE UNIQUE INDEX "LinearConnection_linearOrgId_key" ON "LinearConnection"("linearOrgId");

-- CreateIndex
CREATE UNIQUE INDEX "LinearProjectMapping_projectId_key" ON "LinearProjectMapping"("projectId");

-- CreateIndex
CREATE INDEX "LinearProjectMapping_connectionId_linearTeamId_linearProjec_idx" ON "LinearProjectMapping"("connectionId", "linearTeamId", "linearProjectId");

-- CreateIndex
CREATE UNIQUE INDEX "LinearProjectMapping_connectionId_scopeKey_key" ON "LinearProjectMapping"("connectionId", "scopeKey");

-- AddForeignKey
ALTER TABLE "LinearConnection" ADD CONSTRAINT "LinearConnection_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LinearConnection" ADD CONSTRAINT "LinearConnection_connectedByUserId_fkey" FOREIGN KEY ("connectedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LinearProjectMapping" ADD CONSTRAINT "LinearProjectMapping_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "LinearConnection"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LinearProjectMapping" ADD CONSTRAINT "LinearProjectMapping_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
