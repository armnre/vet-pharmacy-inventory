-- B3: each batch records the seller (supplier) it was bought from, separate from the drug's manufacturer.
-- Batches.supplier text stays as the historical snapshot; new receipts also store supplierId.
ALTER TABLE "Batches" ADD COLUMN IF NOT EXISTS "supplierId" text;

-- Old batches that only had the seller's name get linked when the name matches a supplier exactly (trimmed, case-insensitive).
UPDATE "Batches" b
SET "supplierId" = s."id"
FROM "Suppliers" s
WHERE b."supplierId" IS NULL
  AND b."supplier" IS NOT NULL
  AND btrim(b."supplier") <> ''
  AND lower(btrim(s."name")) = lower(btrim(b."supplier"));

CREATE INDEX IF NOT EXISTS "Batches_supplierId_idx" ON "Batches" ("supplierId");

-- B2: «قلم کالای جدید» dialog records dosage form / strength (شکل/قدرت) next to the other item attributes.
ALTER TABLE "Items" ADD COLUMN IF NOT EXISTS "form" text;
ALTER TABLE "Items" ADD COLUMN IF NOT EXISTS "strength" text;
