-- C2: label/print settings — A4 rows and margins, label font size, QR size override (0 = auto), field toggles.
ALTER TABLE "Settings" ADD COLUMN IF NOT EXISTS "labelRows" integer NOT NULL DEFAULT 8;
ALTER TABLE "Settings" ADD COLUMN IF NOT EXISTS "labelMarginMm" integer NOT NULL DEFAULT 6;
ALTER TABLE "Settings" ADD COLUMN IF NOT EXISTS "labelFontPx" integer NOT NULL DEFAULT 10;
ALTER TABLE "Settings" ADD COLUMN IF NOT EXISTS "labelQrMm" double precision NOT NULL DEFAULT 0;
ALTER TABLE "Settings" ADD COLUMN IF NOT EXISTS "labelShowItem" boolean NOT NULL DEFAULT true;
ALTER TABLE "Settings" ADD COLUMN IF NOT EXISTS "labelShowBatch" boolean NOT NULL DEFAULT true;
ALTER TABLE "Settings" ADD COLUMN IF NOT EXISTS "labelShowExpiry" boolean NOT NULL DEFAULT true;
ALTER TABLE "Settings" ADD COLUMN IF NOT EXISTS "labelShowManual" boolean NOT NULL DEFAULT true;
