-- Vet pharmacy inventory — PostgreSQL schema (idempotent).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['Locations','Staff','Sessions','OtpCodes','Items','Batches','Packages','AuditLog','PackageEvents','Shipments','Requests','Recalls','StockCounts'] LOOP
    EXECUTE format('CREATE TABLE IF NOT EXISTS %I (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      data jsonb NOT NULL DEFAULT ''{}''::jsonb,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now())', t);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I USING gin (data jsonb_path_ops)', t || '_data_gin', t);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I (created_at)', t || '_created', t);
  END LOOP;
END $$;
CREATE SEQUENCE IF NOT EXISTS "Packages_serialNo_seq";
CREATE SEQUENCE IF NOT EXISTS "Shipments_boxNo_seq";
CREATE SEQUENCE IF NOT EXISTS "Requests_requestNo_seq";
CREATE SEQUENCE IF NOT EXISTS "StockCounts_countNo_seq";
-- Hot lookups
CREATE INDEX IF NOT EXISTS packages_serial ON "Packages" (((data->>'serialNo')));
CREATE INDEX IF NOT EXISTS packages_loc ON "Packages" (((data->>'locationId')), ((data->>'status')));
CREATE INDEX IF NOT EXISTS sessions_token ON "Sessions" (((data->>'token')));
CREATE INDEX IF NOT EXISTS staff_username ON "Staff" (((data->>'username')));
CREATE INDEX IF NOT EXISTS staff_phone ON "Staff" (((data->>'phone')));
