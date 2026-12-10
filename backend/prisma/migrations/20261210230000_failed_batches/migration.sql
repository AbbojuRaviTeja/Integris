-- Batches of events the worker gave up on, so they can be inspected and replayed.
CREATE TYPE "FailedBatchStatus" AS ENUM ('FAILED', 'REPLAYING', 'REPLAYED');

CREATE TABLE "failed_batches" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "api_key_id" TEXT NOT NULL,
    "api_key_integration_id" TEXT,
    "events" JSONB NOT NULL,
    "event_count" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL,
    "status" "FailedBatchStatus" NOT NULL DEFAULT 'FAILED',
    "replay_count" INTEGER NOT NULL DEFAULT 0,
    "failed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "replayed_at" TIMESTAMPTZ(3),
    CONSTRAINT "failed_batches_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "failed_batches_organization_id_fkey"
        FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")
        ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "failed_batches_organization_id_failed_at_idx"
ON "failed_batches"("organization_id", "failed_at");

ALTER TABLE "failed_batches" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "failed_batches" FORCE ROW LEVEL SECURITY;
CREATE POLICY "organization_isolation" ON "failed_batches"
    USING (
        "organization_id" = NULLIF(current_setting('app.current_org_id', true), '')::uuid
    )
    WITH CHECK (
        "organization_id" = NULLIF(current_setting('app.current_org_id', true), '')::uuid
    );

GRANT SELECT, INSERT, UPDATE, DELETE ON "failed_batches" TO integris_app;
