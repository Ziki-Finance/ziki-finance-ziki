-- #avatar-library: a table of the avatars an agent can be drawn as, the three characters of the agents bar. Every
-- agent is linked to one of them, in place of the old robot avatar; which one comes from its id, so it stays put.

CREATE TABLE "Avatar" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Avatar_pkey" PRIMARY KEY ("id")
);

INSERT INTO "Avatar" ("id", "name", "position") VALUES
    ('woman', 'Auburn bob', 1),
    ('man', 'Short hair', 2),
    ('coder', 'Hair bun', 3);

UPDATE "Agent" SET "avatar" = (ARRAY['woman', 'man', 'coder'])[1 + mod(abs(hashtext("id")::bigint), 3)::int];

ALTER TABLE "Agent" ADD CONSTRAINT "Agent_avatar_fkey" FOREIGN KEY ("avatar") REFERENCES "Avatar"("id") ON DELETE SET NULL ON UPDATE CASCADE;
