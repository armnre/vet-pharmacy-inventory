-- 005_settings_geofence: system settings, geofences and per-operation geolocation (Phase A).
-- All changes are additive; defaults match the previous hard-coded behaviour.

-- ---------------------------------------------------------------- settings
CREATE TABLE IF NOT EXISTS "Settings" (
  -- single row: the default makes INSERT without an explicit id land on the same row
  "id" text PRIMARY KEY DEFAULT 'general',
  -- expiry thresholds (days) — were NEAR_DAYS=90 / CRITICAL_DAYS=30 constants
  "nearDays" double precision NOT NULL DEFAULT 90,
  "criticalDays" double precision NOT NULL DEFAULT 30,
  -- days before an unconfirmed box is flagged — was UNCONFIRMED_BOX_DAYS=7
  "unconfirmedBoxDays" double precision NOT NULL DEFAULT 7,
  -- require an admin to dispose (off by default)
  "disposeNeedsApproval" boolean NOT NULL DEFAULT false,
  -- show the stock value column (off by default)
  "showStockValue" boolean NOT NULL DEFAULT false,
  -- "record location during operations": store lat/lng/accuracy next to the operation
  "geoRecord" boolean NOT NULL DEFAULT false,
  -- "operations must happen inside the geofence": reject outside (viewing stays free)
  "geoEnforce" boolean NOT NULL DEFAULT false,
  -- JSON array of operation types the two switches apply to, e.g. ["use","send"]
  "geoOps" text NOT NULL DEFAULT '["use"]',
  -- accuracy worse than this (metres) is rejected / retried
  "geoAccuracyM" double precision NOT NULL DEFAULT 150,
  -- allow "record an exception with a reason" when GPS is missing or outside
  "geoAllowException" boolean NOT NULL DEFAULT false,
  -- the admin role may be exempted from enforcement (default: exempt)
  "geoAdminExempt" boolean NOT NULL DEFAULT true,
  "updatedAt" timestamptz
);
INSERT INTO "Settings" ("id") VALUES ('general') ON CONFLICT ("id") DO NOTHING;

-- ---------------------------------------------------------------- geofences
CREATE TABLE IF NOT EXISTS "Geofences" (
  "id" text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "name" text,
  -- site | role
  "scopeType" text NOT NULL,
  -- location id for "site", role name for "role"
  "scopeId" text NOT NULL,
  "lat" double precision NOT NULL,
  "lng" double precision NOT NULL,
  -- radius in metres
  "radiusM" double precision NOT NULL,
  "active" boolean NOT NULL DEFAULT true,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "Geofences_scope_idx" ON "Geofences" ("scopeType", "scopeId");
CREATE INDEX IF NOT EXISTS "Geofences_active_idx" ON "Geofences" ("active");

-- ------------------------------------------- geolocation on the operation row
ALTER TABLE "AuditLog" ADD COLUMN IF NOT EXISTS "lat" double precision;
ALTER TABLE "AuditLog" ADD COLUMN IF NOT EXISTS "lng" double precision;
ALTER TABLE "AuditLog" ADD COLUMN IF NOT EXISTS "accuracy" double precision;
ALTER TABLE "AuditLog" ADD COLUMN IF NOT EXISTS "distanceFromCenter" double precision;
ALTER TABLE "AuditLog" ADD COLUMN IF NOT EXISTS "insideFlag" boolean;
ALTER TABLE "AuditLog" ADD COLUMN IF NOT EXISTS "exceptionReason" text;

ALTER TABLE "PackageEvents" ADD COLUMN IF NOT EXISTS "lat" double precision;
ALTER TABLE "PackageEvents" ADD COLUMN IF NOT EXISTS "lng" double precision;
ALTER TABLE "PackageEvents" ADD COLUMN IF NOT EXISTS "accuracy" double precision;
ALTER TABLE "PackageEvents" ADD COLUMN IF NOT EXISTS "distanceFromCenter" double precision;
ALTER TABLE "PackageEvents" ADD COLUMN IF NOT EXISTS "insideFlag" boolean;
ALTER TABLE "PackageEvents" ADD COLUMN IF NOT EXISTS "exceptionReason" text;
-- link a package event to its operation row (used by the map's drug filter)
ALTER TABLE "PackageEvents" ADD COLUMN IF NOT EXISTS "auditLogId" text;

-- ------------------------------------------------------------- stock value
-- unit price so "show stock value" has something real to show
ALTER TABLE "Items" ADD COLUMN IF NOT EXISTS "unitPrice" double precision NOT NULL DEFAULT 0;

-- ------------------------------------------------------------- map indexes
CREATE INDEX IF NOT EXISTS "AuditLog_createdAt_type_idx" ON "AuditLog" ("createdAt", "type");
CREATE INDEX IF NOT EXISTS "AuditLog_location_createdAt_idx" ON "AuditLog" ("locationId", "createdAt");
CREATE INDEX IF NOT EXISTS "AuditLog_outside_idx" ON "AuditLog" ("createdAt") WHERE "insideFlag" = false;
CREATE INDEX IF NOT EXISTS "AuditLog_geo_idx" ON "AuditLog" ("lat", "lng") WHERE "lat" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "PackageEvents_auditLogId_idx" ON "PackageEvents" ("auditLogId");
