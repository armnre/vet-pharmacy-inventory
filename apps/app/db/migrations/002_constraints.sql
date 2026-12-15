-- 002_constraints: integrity the app relies on.
CREATE UNIQUE INDEX IF NOT EXISTS "Staff_phone_unique" ON "Staff" ("phone") WHERE "phone" IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "Staff_username_unique" ON "Staff" (lower("username")) WHERE "username" IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "Sessions_token_unique" ON "Sessions" ("token");
-- One open box per sender location (B8: two keepers can't both open one).
CREATE UNIQUE INDEX IF NOT EXISTS "Shipments_one_open_box" ON "Shipments" ("fromLocationId") WHERE "status" = 'pack';
-- One open stock count per location.
CREATE UNIQUE INDEX IF NOT EXISTS "StockCounts_one_open" ON "StockCounts" ("locationId") WHERE "status" IN ('open', 'review');
