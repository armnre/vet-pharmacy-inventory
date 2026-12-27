-- A5: QR labels can carry a link to /q/<code> instead of the short code (off by default; needs PUBLIC_BASE_URL).
ALTER TABLE "Settings" ADD COLUMN IF NOT EXISTS "qrAsLink" boolean NOT NULL DEFAULT false;
