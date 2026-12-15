-- B10/B11: unguessable public id printed in each package's QR ("PK-<publicId>"); P-n stays for display.
ALTER TABLE "Packages" ADD COLUMN IF NOT EXISTS "publicId" text;
UPDATE "Packages" SET "publicId" = upper(substr(md5(random()::text || id::text || clock_timestamp()::text), 1, 16)) WHERE "publicId" IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS packages_public_id_uq ON "Packages" ("publicId");
