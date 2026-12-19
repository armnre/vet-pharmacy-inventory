-- Multi-drug requests: each line stays its own request (decided on its own), linked by groupId.
ALTER TABLE "Requests" ADD COLUMN IF NOT EXISTS "groupId" text;
CREATE INDEX IF NOT EXISTS "Requests_group_idx" ON "Requests" ("groupId");
