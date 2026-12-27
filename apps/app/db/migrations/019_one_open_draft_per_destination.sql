-- C8/C10: several open drafts may coexist (one per source -> destination); before this only one open draft per source location was allowed,
-- so «شروع اسکن بسته‌ها» for a second destination failed with a raw unique-constraint error.
DROP INDEX IF EXISTS "Shipments_one_open_box";
CREATE UNIQUE INDEX IF NOT EXISTS "Shipments_one_open_box" ON "Shipments" ("fromLocationId", "toLocationId") WHERE "status" = 'pack';
