-- 022_attendance_geo_proof_qr: employer additions (pharmacy warehouse) —
--   1) Locations carry an optional geographic position (lat/lng/radiusM) so halls/rooms inside a farm
--      or warehouse are shown with a kind and a map position (the location's site geofence is derived from it).
--   2) A QR point can be general (both) or enter-only (in) / exit-only (out): "direction".
--   3) Attendance proof: an optional/allowed photo or short video attached to a scan (table attendance_proofs)
--      and the Settings toggle "attendanceProofRequired".
-- All changes are additive; existing rows and tables are untouched. No physical deletion is introduced.

ALTER TABLE "Locations" ADD COLUMN IF NOT EXISTS "lat" double precision;
ALTER TABLE "Locations" ADD COLUMN IF NOT EXISTS "lng" double precision;
ALTER TABLE "Locations" ADD COLUMN IF NOT EXISTS "radiusM" double precision;

ALTER TABLE "attendance_points" ADD COLUMN IF NOT EXISTS "direction" text NOT NULL DEFAULT 'both';

ALTER TABLE "attendance_events" ADD COLUMN IF NOT EXISTS "proofKind" text;

ALTER TABLE "Settings" ADD COLUMN IF NOT EXISTS "attendanceProofRequired" boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "attendance_proofs" (
  "id" text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "eventId" text NOT NULL,
  "staffId" text NOT NULL,
  -- photo | video
  "kind" text NOT NULL,
  "mimeType" text NOT NULL,
  "size" double precision,
  "durationSec" double precision,
  -- base64 data URL (image/jpeg|png|webp or video/webm|mp4|quicktime)
  "data" text,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "attendance_proofs_event_idx" ON "attendance_proofs" ("eventId");
CREATE INDEX IF NOT EXISTS "attendance_proofs_created_idx" ON "attendance_proofs" ("createdAt");
