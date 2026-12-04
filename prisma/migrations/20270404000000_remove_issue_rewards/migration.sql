-- Remove issue rewards (#rewards, #ziki-coins): issues carry no price, no funding, no escrow, no project budget and no
-- payout. Earning is security-check pay only.
--
-- Money first. The ledger is append-only (CoinEntry refuses updates and deletes), so every past row stays, past issue
-- payouts included: they are `release` rows inside people's wallets. What is still HELD for issues goes back to whoever
-- put it in, by the same rules the removed code used when an issue closed unpaid or an owner took a budget back:
--   1. an issue's escrow first returns to its project's budget whatever that budget reserved for it (lib/coins/escrow.ts
--      returnReservedToBudget: min(escrow, reserve + unreserve on the issue), kind `unreserve`);
--   2. the rest of the escrow goes to the people who funded the issue, split by what each still has behind it
--      (-(fund_issue + refund) on their wallet for that issue), largest remainder so no Zik is lost (refundEscrow,
--      lib/coins/math.ts splitByWeight), kind `refund`;
--   3. every project budget then goes to the people who funded it, split by -(fund_budget + budget_return) on their
--      wallet for that project, the same way (lib/coins/budget.ts returnUnusedBudget), kind `budget_return`.
-- Each row has a fixed source key, so a rerun adds nothing. Ties in the split go to the lower user id.

-- 1. Reserved Ziks back to the project's budget.
WITH held AS (
  SELECT e."bugId", SUM(e."amount") AS escrow,
         GREATEST(0, SUM(CASE WHEN e."kind" IN ('reserve', 'unreserve') THEN e."amount" ELSE 0 END)) AS reserved
  FROM "CoinEntry" AS e
  WHERE e."account" = 'escrow' AND e."bugId" IS NOT NULL
  GROUP BY e."bugId"
), moves AS (
  SELECT h."bugId", b."projectId", LEAST(h.escrow, h.reserved) AS amount
  FROM held AS h
  JOIN "Bug" AS b ON b."id" = h."bugId"
  WHERE h.escrow > 0 AND LEAST(h.escrow, h.reserved) > 0
)
INSERT INTO "CoinEntry" ("id", "account", "userId", "bugId", "projectId", "kind", "amount", "sourceKey", "createdAt")
SELECT 'remove-rewards:unreserve:' || m."bugId" || ':' || side.account, side.account::"CoinAccount", NULL, m."bugId", m."projectId",
       'unreserve', side.sign * m.amount, 'remove-rewards:unreserve:' || m."bugId" || ':' || side.account, NOW()
FROM moves AS m
CROSS JOIN (VALUES ('escrow', -1), ('budget', 1)) AS side(account, sign)
ON CONFLICT ("sourceKey") DO NOTHING;

-- 2. The rest of each escrow back to the issue's funders.
WITH escrow AS (
  SELECT "bugId", SUM("amount") AS total
  FROM "CoinEntry"
  WHERE "account" = 'escrow' AND "bugId" IS NOT NULL
  GROUP BY "bugId"
  HAVING SUM("amount") > 0
), weights AS (
  SELECT w."bugId", w."userId", -SUM(w."amount") AS weight
  FROM "CoinEntry" AS w
  JOIN escrow AS e ON e."bugId" = w."bugId"
  WHERE w."account" = 'wallet' AND w."userId" IS NOT NULL AND w."kind" IN ('fund_issue', 'refund')
  GROUP BY w."bugId", w."userId"
  HAVING -SUM(w."amount") > 0
), parts AS (
  SELECT w."bugId", w."userId", e.total,
         DIV(e.total * w.weight, SUM(w.weight) OVER (PARTITION BY w."bugId")) AS base,
         MOD(e.total * w.weight, SUM(w.weight) OVER (PARTITION BY w."bugId")) AS remainder
  FROM weights AS w
  JOIN escrow AS e ON e."bugId" = w."bugId"
), ranked AS (
  SELECT p.*,
         ROW_NUMBER() OVER (PARTITION BY p."bugId" ORDER BY p.remainder DESC, p."userId") AS place,
         p.total - SUM(p.base) OVER (PARTITION BY p."bugId") AS leftover
  FROM parts AS p
), shares AS (
  SELECT "bugId", "userId", base + CASE WHEN place <= leftover THEN 1 ELSE 0 END AS share
  FROM ranked
)
INSERT INTO "CoinEntry" ("id", "account", "userId", "bugId", "projectId", "kind", "amount", "sourceKey", "createdAt")
SELECT 'remove-rewards:refund:' || s."bugId" || ':' || s."userId" || ':' || side.account, side.account::"CoinAccount",
       CASE WHEN side.account = 'wallet' THEN s."userId" END, s."bugId", NULL,
       'refund', side.sign * s.share, 'remove-rewards:refund:' || s."bugId" || ':' || s."userId" || ':' || side.account, NOW()
FROM shares AS s
CROSS JOIN (VALUES ('escrow', -1), ('wallet', 1)) AS side(account, sign)
WHERE s.share > 0
ON CONFLICT ("sourceKey") DO NOTHING;

-- 3. Every project budget back to the people who funded it.
WITH budget AS (
  SELECT "projectId", SUM("amount") AS total
  FROM "CoinEntry"
  WHERE "account" = 'budget' AND "projectId" IS NOT NULL
  GROUP BY "projectId"
  HAVING SUM("amount") > 0
), weights AS (
  SELECT w."projectId", w."userId", -SUM(w."amount") AS weight
  FROM "CoinEntry" AS w
  JOIN budget AS b ON b."projectId" = w."projectId"
  WHERE w."account" = 'wallet' AND w."userId" IS NOT NULL AND w."kind" IN ('fund_budget', 'budget_return')
  GROUP BY w."projectId", w."userId"
  HAVING -SUM(w."amount") > 0
), parts AS (
  SELECT w."projectId", w."userId", b.total,
         DIV(b.total * w.weight, SUM(w.weight) OVER (PARTITION BY w."projectId")) AS base,
         MOD(b.total * w.weight, SUM(w.weight) OVER (PARTITION BY w."projectId")) AS remainder
  FROM weights AS w
  JOIN budget AS b ON b."projectId" = w."projectId"
), ranked AS (
  SELECT p.*,
         ROW_NUMBER() OVER (PARTITION BY p."projectId" ORDER BY p.remainder DESC, p."userId") AS place,
         p.total - SUM(p.base) OVER (PARTITION BY p."projectId") AS leftover
  FROM parts AS p
), shares AS (
  SELECT "projectId", "userId", base + CASE WHEN place <= leftover THEN 1 ELSE 0 END AS share
  FROM ranked
)
INSERT INTO "CoinEntry" ("id", "account", "userId", "bugId", "projectId", "kind", "amount", "sourceKey", "createdAt")
SELECT 'remove-rewards:budget-return:' || s."projectId" || ':' || s."userId" || ':' || side.account, side.account::"CoinAccount",
       CASE WHEN side.account = 'wallet' THEN s."userId" END, NULL, s."projectId",
       'budget_return', side.sign * s.share, 'remove-rewards:budget-return:' || s."projectId" || ':' || s."userId" || ':' || side.account, NOW()
FROM shares AS s
CROSS JOIN (VALUES ('budget', -1), ('wallet', 1)) AS side(account, sign)
WHERE s.share > 0
ON CONFLICT ("sourceKey") DO NOTHING;

-- Anything still held has nobody to go back to (no funder on record). It is left where it is and named here, rather
-- than failing the deploy.
DO $$
DECLARE
  stuck RECORD;
BEGIN
  FOR stuck IN
    SELECT "account", COALESCE("bugId", "projectId") AS owner, SUM("amount") AS held
    FROM "CoinEntry"
    WHERE "account" IN ('escrow', 'budget')
    GROUP BY "account", COALESCE("bugId", "projectId")
    HAVING SUM("amount") <> 0
  LOOP
    RAISE WARNING 'remove_issue_rewards: % % still holds % Ziks with no funder to return them to', stuck."account", stuck.owner, stuck.held;
  END LOOP;
END $$;

-- The enum values stay: past ledger rows use them (escrow and budget accounts; fund_issue, fee, refund, fund_budget,
-- reserve, unreserve, budget_return kinds; the issue payout roles), and the rows above are written with them. Nothing
-- new writes them.

-- Then the reward, funding and payout fields.
DROP TABLE "RewardEstimate";

ALTER TABLE "Bug"
  DROP COLUMN "reward",
  DROP COLUMN "rewardEstimateCount",
  DROP COLUMN "rewardFixedAt",
  DROP COLUMN "rewardEstimatedAt",
  DROP COLUMN "lockedPriceZik",
  DROP COLUMN "zikiEstimateZik",
  DROP COLUMN "zikiEstimateReason",
  DROP COLUMN "zikiEstimatedAt",
  DROP COLUMN "rewardOverrideZik",
  DROP COLUMN "payoutReleasedAt";

ALTER TABLE "Membership" DROP COLUMN "canFundIssues";

ALTER TABLE "Project"
  DROP COLUMN "budgetAlert",
  DROP COLUMN "budgetPausedAt";

ALTER TABLE "IssueClaim" DROP COLUMN "awardedByUserId";

ALTER TABLE "IssueBid"
  DROP COLUMN "cliqueShare",
  DROP COLUMN "cliqueAgentIds";

ALTER TABLE "Cluster" DROP COLUMN "cliqueShare";

ALTER TABLE "ClusterMember" DROP COLUMN "cliqueShare";
