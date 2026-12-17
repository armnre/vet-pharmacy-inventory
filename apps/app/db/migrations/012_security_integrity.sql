-- Round 1 (fix/stabilize-security): sign-in throttling, session cleanup marker, unique supplier invoice numbers.
-- Additive only.

-- Every password sign-in attempt (success or failure), for per-username and per-IP throttling.
CREATE TABLE IF NOT EXISTS "LoginAttempts" (
  "id" text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "username" text,
  "ip" text,
  "success" boolean,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "LoginAttempts_user_idx" ON "LoginAttempts" ("username", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "LoginAttempts_ip_idx" ON "LoginAttempts" ("ip", "createdAt" DESC);

-- When expired sessions / codes were last cleaned (at most once an hour on sign-in).
ALTER TABLE "Settings" ADD COLUMN IF NOT EXISTS "sessionsCleanedAt" text;

-- Expired-row cleanup scans these.
CREATE INDEX IF NOT EXISTS "Sessions_expiresAt_idx" ON "Sessions" ("expiresAt");
CREATE INDEX IF NOT EXISTS "OtpCodes_phone_createdAt_idx" ON "OtpCodes" ("phone", "createdAt" DESC);

-- Duplicate supplier invoice numbers: keep the oldest as is; give later copies a "-dupN" suffix
-- (no row is deleted) and record each rename in the audit log, then enforce uniqueness.
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT "id", "invoiceNo", "supplierId", "locationId",
           row_number() OVER (PARTITION BY "supplierId", "invoiceNo" ORDER BY "createdAt", "id") AS n
    FROM "Invoices"
    WHERE "invoiceNo" IS NOT NULL AND "invoiceNo" <> '' AND "supplierId" IS NOT NULL
  LOOP
    IF r.n > 1 THEN
      UPDATE "Invoices" SET "invoiceNo" = r."invoiceNo" || '-dup' || (r.n - 1) WHERE "id" = r."id";
      INSERT INTO "AuditLog" ("summary", "type", "locationId", "staffName", "packageCount")
      VALUES ('مهاجرت ۰۱۲: شماره فاکتور تکراری «' || r."invoiceNo" || '» به «' || r."invoiceNo" || '-dup' || (r.n - 1) || '» تغییر کرد', 'system', r."locationId", 'سیستم', 0);
    END IF;
  END LOOP;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "Invoices_supplier_invoiceNo_uq"
  ON "Invoices" ("supplierId", "invoiceNo")
  WHERE "invoiceNo" IS NOT NULL AND "invoiceNo" <> '' AND "supplierId" IS NOT NULL;
