-- #admin-stats: one row per Europe/Berlin day with the platform's totals (signups, tickets, settled AI usage),
-- recorded and emailed to the admin once a day at 17:00 Berlin time.
CREATE TABLE "AdminDailyStats" (
    "day" DATE NOT NULL,
    "users" INTEGER NOT NULL,
    "tickets" INTEGER NOT NULL,
    "aiCostMicroUsdDay" BIGINT NOT NULL,
    "aiTokensDay" BIGINT NOT NULL,
    "aiCostMicroUsdTotal" BIGINT NOT NULL,
    "aiTokensTotal" BIGINT NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "emailClaimedAt" TIMESTAMP(3),
    "emailedAt" TIMESTAMP(3),

    CONSTRAINT "AdminDailyStats_pkey" PRIMARY KEY ("day")
);
