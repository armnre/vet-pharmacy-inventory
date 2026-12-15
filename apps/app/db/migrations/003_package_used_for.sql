-- B12: where a consumed package went (farm, flock or animal).
ALTER TABLE "Packages" ADD COLUMN IF NOT EXISTS "usedFor" text;
