-- #1680: remember, per person and on the server, the organisation and project they last worked in.
ALTER TABLE "User" ADD COLUMN "lastOrganisationId" TEXT;
ALTER TABLE "User" ADD COLUMN "lastProjectId" TEXT;
