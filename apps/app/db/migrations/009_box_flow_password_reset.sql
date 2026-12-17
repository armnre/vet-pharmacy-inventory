-- Box flow redesign: destination, recipient, note and a pre-printed raw QR label are set when the box is sent;
-- sender and receiver names/roles are kept on the box. Admin password reset forces a change at next sign-in.
ALTER TABLE "Shipments" ADD COLUMN IF NOT EXISTS "labelCode" text;
ALTER TABLE "Shipments" ADD COLUMN IF NOT EXISTS "note" text;
ALTER TABLE "Shipments" ADD COLUMN IF NOT EXISTS "recipientStaffId" text;
ALTER TABLE "Shipments" ADD COLUMN IF NOT EXISTS "recipientName" text;
ALTER TABLE "Shipments" ADD COLUMN IF NOT EXISTS "senderName" text;
ALTER TABLE "Shipments" ADD COLUMN IF NOT EXISTS "senderRole" text;
ALTER TABLE "Shipments" ADD COLUMN IF NOT EXISTS "receiverName" text;
ALTER TABLE "Shipments" ADD COLUMN IF NOT EXISTS "receiverRole" text;
CREATE UNIQUE INDEX IF NOT EXISTS "Shipments_labelCode_key" ON "Shipments" ("labelCode") WHERE "labelCode" IS NOT NULL;
ALTER TABLE "Staff" ADD COLUMN IF NOT EXISTS "mustChangePassword" boolean;
