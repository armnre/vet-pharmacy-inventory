-- Stage 0: real client IP for OTP rate limiting (secondary key; phone stays the primary key).
ALTER TABLE "OtpCodes" ADD COLUMN IF NOT EXISTS "ip" text;
CREATE INDEX IF NOT EXISTS "OtpCodes_ip_createdAt_idx" ON "OtpCodes" ("ip", "createdAt");
