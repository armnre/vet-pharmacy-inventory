-- Full drug-request flow: the requester picks the source location, may attach a prescription,
-- the source approves (possibly with an edited quantity), rejects with a reason, or the requester cancels.
ALTER TABLE "Requests" ADD COLUMN IF NOT EXISTS "toLocationId" text;
ALTER TABLE "Requests" ADD COLUMN IF NOT EXISTS "approvedQty" double precision;
ALTER TABLE "Requests" ADD COLUMN IF NOT EXISTS "staffName" text;
ALTER TABLE "Requests" ADD COLUMN IF NOT EXISTS "decidedBy" text;
ALTER TABLE "Requests" ADD COLUMN IF NOT EXISTS "decidedAt" text;
ALTER TABLE "Requests" ADD COLUMN IF NOT EXISTS "decisionNote" text;
ALTER TABLE "Requests" ADD COLUMN IF NOT EXISTS "fileCount" double precision;
ALTER TABLE "Requests" ADD COLUMN IF NOT EXISTS "updatedAt" text;
CREATE INDEX IF NOT EXISTS "Requests_to_status_idx" ON "Requests" ("toLocationId", "status");
CREATE INDEX IF NOT EXISTS "Requests_location_idx" ON "Requests" ("locationId", "createdAt" DESC);

CREATE TABLE IF NOT EXISTS "RequestFiles" (
  "id" text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "requestId" text,
  "name" text,
  "mimeType" text,
  "size" double precision,
  "data" text,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "RequestFiles_request_idx" ON "RequestFiles" ("requestId");
