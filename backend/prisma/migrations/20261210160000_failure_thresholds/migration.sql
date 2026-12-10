ALTER TABLE "api_events"
ADD COLUMN "target_key" TEXT,
ADD COLUMN "failure_group_key" TEXT;

CREATE INDEX "api_events_integration_id_failure_group_key_timestamp_idx"
ON "api_events"("integration_id", "failure_group_key", "timestamp");

CREATE INDEX "api_events_integration_id_target_key_timestamp_idx"
ON "api_events"("integration_id", "target_key", "timestamp");
