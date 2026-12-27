-- C5: whether recording a short video is required when registering consumption (default: optional).
ALTER TABLE "Settings" ADD COLUMN IF NOT EXISTS "videoRequired" boolean NOT NULL DEFAULT false;
