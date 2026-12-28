-- Flows redesign: a request's own box and a manual box for the same destination may be open at the same time,
-- so the one-open-box-per-destination unique index is replaced by a plain lookup index.
DROP INDEX IF EXISTS "Shipments_one_open_box";
CREATE INDEX IF NOT EXISTS "Shipments_open_box_dest" ON "Shipments" ("fromLocationId", "toLocationId") WHERE "status" = 'pack';
