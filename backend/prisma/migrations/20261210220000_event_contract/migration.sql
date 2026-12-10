-- Fields of the versioned event format. All are optional or defaulted, so existing rows and
-- older senders are unaffected.
ALTER TABLE "api_events"
  ADD COLUMN "schema_version" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "error_category" TEXT,
  ADD COLUMN "sdk_version" TEXT,
  ADD COLUMN "api_version" TEXT;
