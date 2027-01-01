-- 023_packages_created_at: every package row carries its own creation time.
--   The standalone database never had "Packages"."createdAt" (the Zite platform added it implicitly), while the
--   "supplier purchases" report filtered and sorted packages by createdAt. The column is added, backfilled from the
--   earliest package event (or the earliest archived event, when the live events were already archived) and then
--   defaults to now() for new receipts. Additive only; no row or column is removed.

ALTER TABLE "Packages" ADD COLUMN IF NOT EXISTS "createdAt" timestamptz;

UPDATE "Packages" p
SET "createdAt" = COALESCE(
  (SELECT min(pe."createdAt") FROM "PackageEvents" pe WHERE pe."packageId" = p.id),
  (SELECT min(pa."originalCreatedAt"::timestamptz) FROM "PackageEventsArchive" pa WHERE pa."packageId" = p.id AND pa."originalCreatedAt" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}'),
  now()
)
WHERE p."createdAt" IS NULL;

ALTER TABLE "Packages" ALTER COLUMN "createdAt" SET DEFAULT now();
ALTER TABLE "Packages" ALTER COLUMN "createdAt" SET NOT NULL;

CREATE INDEX IF NOT EXISTS "Packages_createdAt_idx" ON "Packages" ("createdAt");
