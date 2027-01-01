-- 021_attendance: attendance system (Section H) — points with printable QR, sessions, events,
-- shifts/assignments/holidays, staff devices, attendance settings and the role flag.
-- All changes are additive; existing rows and tables are untouched.

-- ---------------------------------------------------------------- points
CREATE TABLE IF NOT EXISTS "attendance_points" (
  "id" text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "locationId" text NOT NULL,
  "name" text NOT NULL,
  -- public, unguessable code printed in the QR: AT-<16 chars>
  "code" text NOT NULL,
  -- fixed (default, client request) | rotating (HMAC token every 30 s)
  "mode" text NOT NULL DEFAULT 'fixed',
  -- HMAC secret for rotating points (never printed; only the timed token is)
  "rotatingSecret" text,
  "active" boolean NOT NULL DEFAULT true,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "revokedAt" timestamptz,
  "rotatedAt" timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS "attendance_points_code_key" ON "attendance_points" ("code");
CREATE INDEX IF NOT EXISTS "attendance_points_location_idx" ON "attendance_points" ("locationId");

-- ---------------------------------------------------------------- sessions
CREATE TABLE IF NOT EXISTS "attendance_sessions" (
  "id" text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "staffId" text NOT NULL,
  "locationId" text NOT NULL,
  "pointInId" text,
  "pointOutId" text,
  "checkInAt" timestamptz NOT NULL,
  "checkOutAt" timestamptz,
  "durationMin" integer,
  -- open | closed | auto_closed | manual
  "status" text NOT NULL DEFAULT 'open',
  "flags" text,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);
-- one open session per staff member (concurrency-safe toggle)
CREATE UNIQUE INDEX IF NOT EXISTS "attendance_sessions_one_open" ON "attendance_sessions" ("staffId") WHERE "checkOutAt" IS NULL;
CREATE INDEX IF NOT EXISTS "attendance_sessions_staff_at" ON "attendance_sessions" ("staffId", "checkInAt" DESC);
CREATE INDEX IF NOT EXISTS "attendance_sessions_loc_at" ON "attendance_sessions" ("locationId", "checkInAt" DESC);

-- ---------------------------------------------------------------- events
CREATE TABLE IF NOT EXISTS "attendance_events" (
  "id" text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "sessionId" text,
  "staffId" text NOT NULL,
  "pointId" text,
  "locationId" text NOT NULL,
  -- in | out
  "type" text NOT NULL,
  -- server time (authoritative)
  "at" timestamptz NOT NULL,
  "clientAt" timestamptz,
  -- client UUID: idempotency for retries and the offline queue
  "clientEventId" text,
  "lat" double precision,
  "lng" double precision,
  "accuracy" double precision,
  "distance" double precision,
  "inside" boolean,
  -- ok | outside | low_accuracy | no_gps | duplicate | flagged | manual | late_sync
  "status" text NOT NULL,
  "flags" text,
  "deviceHash" text,
  "note" text,
  -- scan | manual | auto_close
  "createdVia" text NOT NULL DEFAULT 'scan',
  "correctedBy" text,
  "correctionReason" text,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "attendance_events_client_event" ON "attendance_events" ("clientEventId") WHERE "clientEventId" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "attendance_events_staff_at" ON "attendance_events" ("staffId", "at" DESC);
CREATE INDEX IF NOT EXISTS "attendance_events_loc_at" ON "attendance_events" ("locationId", "at" DESC);
CREATE INDEX IF NOT EXISTS "attendance_events_session" ON "attendance_events" ("sessionId");

-- ---------------------------------------------------------------- shifts
CREATE TABLE IF NOT EXISTS "attendance_shifts" (
  "id" text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "name" text NOT NULL,
  -- minutes from midnight (Tehran local time)
  "startMin" integer NOT NULL,
  "endMin" integer NOT NULL,
  "graceLateMin" integer NOT NULL DEFAULT 0,
  "graceEarlyMin" integer NOT NULL DEFAULT 0,
  -- JSON array of Jalali weekdays 0..6 (Saturday .. Friday)
  "days" text NOT NULL DEFAULT '[0,1,2,3,4,5]',
  "locationId" text,
  "active" boolean NOT NULL DEFAULT true,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "deletedAt" timestamptz
);
CREATE INDEX IF NOT EXISTS "attendance_shifts_active_idx" ON "attendance_shifts" ("active");

-- ---------------------------------------------------------------- assignments
CREATE TABLE IF NOT EXISTS "attendance_assignments" (
  "id" text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  -- one of staffId / roleId is set: roleId may be a base role name or a custom role id
  "staffId" text,
  "roleId" text,
  "shiftId" text NOT NULL,
  -- optional validity window (ISO dates YYYY-MM-DD)
  "fromDate" text,
  "toDate" text,
  "active" boolean NOT NULL DEFAULT true,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "attendance_assignments_shift_idx" ON "attendance_assignments" ("shiftId");

-- ---------------------------------------------------------------- holidays
CREATE TABLE IF NOT EXISTS "attendance_holidays" (
  "id" text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  -- ISO date YYYY-MM-DD (shown as Jalali)
  "date" text NOT NULL,
  "title" text NOT NULL,
  "active" boolean NOT NULL DEFAULT true,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "attendance_holidays_date_key" ON "attendance_holidays" ("date");

-- ---------------------------------------------------------------- device binding
CREATE TABLE IF NOT EXISTS "staff_devices" (
  "id" text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "staffId" text NOT NULL,
  -- sha256 of the random browser device id (not a fingerprint)
  "deviceHash" text NOT NULL,
  "firstSeenAt" timestamptz NOT NULL DEFAULT now(),
  "lastSeenAt" timestamptz,
  "approved" boolean NOT NULL DEFAULT false,
  "note" text
);
CREATE UNIQUE INDEX IF NOT EXISTS "staff_devices_staff_device_key" ON "staff_devices" ("staffId", "deviceHash");
CREATE INDEX IF NOT EXISTS "staff_devices_device_idx" ON "staff_devices" ("deviceHash");

-- ---------------------------------------------------------------- settings
ALTER TABLE "Settings" ADD COLUMN IF NOT EXISTS "attendanceEnabled" boolean NOT NULL DEFAULT false;
ALTER TABLE "Settings" ADD COLUMN IF NOT EXISTS "attendanceEnforceGeofence" boolean NOT NULL DEFAULT true;
ALTER TABLE "Settings" ADD COLUMN IF NOT EXISTS "attendanceMaxAccuracyM" double precision NOT NULL DEFAULT 100;
ALTER TABLE "Settings" ADD COLUMN IF NOT EXISTS "attendanceMinIntervalSec" double precision NOT NULL DEFAULT 60;
ALTER TABLE "Settings" ADD COLUMN IF NOT EXISTS "attendanceAutoCloseHours" double precision NOT NULL DEFAULT 14;
ALTER TABLE "Settings" ADD COLUMN IF NOT EXISTS "attendanceDeviceBinding" boolean NOT NULL DEFAULT true;
ALTER TABLE "Settings" ADD COLUMN IF NOT EXISTS "attendanceRetentionDays" double precision NOT NULL DEFAULT 365;
ALTER TABLE "Settings" ADD COLUMN IF NOT EXISTS "attendanceLateSyncHours" double precision NOT NULL DEFAULT 24;

-- ---------------------------------------------------------------- role flag
-- custom roles are tracked by default; the admin can switch a role off
ALTER TABLE "Roles" ADD COLUMN IF NOT EXISTS "attendanceTracked" boolean NOT NULL DEFAULT true;
