-- Plan a feature (/features) is removed from the app: its plans and their publication receipts go with it.
-- The ideas and issues a plan published stay as they are (FeaturePlanItem only pointed at them).
DROP TABLE "FeaturePlanItem";
DROP TABLE "FeaturePlan";
