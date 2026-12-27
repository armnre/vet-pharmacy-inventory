-- C12: role builder — explicit permission matrix (JSON array), role-level location scope (JSON array) and soft delete (no physical delete).
ALTER TABLE "Roles" ADD COLUMN IF NOT EXISTS "permissions" text;
ALTER TABLE "Roles" ADD COLUMN IF NOT EXISTS "locationIds" text;
ALTER TABLE "Roles" ADD COLUMN IF NOT EXISTS "deletedAt" timestamptz;
