-- 024_media_disk_storage: attendance proofs and consumption videos can be stored on disk (UPLOAD_DIR) instead of
--   base64 rows inside PostgreSQL. "storage" is 'disk' (bytes live in a file named by "path", relative to UPLOAD_DIR),
--   'db' (legacy/fallback: data URL in "data") or NULL for rows written before this migration.
--   "sha256" is the content hash of the stored bytes; "purgedAt" marks content removed by retention cleanup
--   (the row itself stays: nothing is physically deleted from the business tables).
-- Additive only; existing rows, columns and data are untouched.

ALTER TABLE "attendance_proofs" ADD COLUMN IF NOT EXISTS "storage" text;
ALTER TABLE "attendance_proofs" ADD COLUMN IF NOT EXISTS "path" text;
ALTER TABLE "attendance_proofs" ADD COLUMN IF NOT EXISTS "sha256" text;
ALTER TABLE "attendance_proofs" ADD COLUMN IF NOT EXISTS "purgedAt" timestamptz;

ALTER TABLE "UsageVideos" ADD COLUMN IF NOT EXISTS "storage" text;
ALTER TABLE "UsageVideos" ADD COLUMN IF NOT EXISTS "path" text;
ALTER TABLE "UsageVideos" ADD COLUMN IF NOT EXISTS "sha256" text;
ALTER TABLE "UsageVideos" ADD COLUMN IF NOT EXISTS "purgedAt" timestamptz;

CREATE INDEX IF NOT EXISTS "attendance_proofs_storage_idx" ON "attendance_proofs" ("storage", "createdAt");
CREATE INDEX IF NOT EXISTS "UsageVideos_storage_idx" ON "UsageVideos" ("storage", "createdAt");
