-- Where incident notifications go, and the record of what was sent.
CREATE TYPE "notification_channel_type" AS ENUM ('SLACK', 'EMAIL', 'WEBHOOK');
CREATE TYPE "notification_status" AS ENUM ('PENDING', 'SENT', 'FAILED');

CREATE TABLE "notification_channels" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "type" "notification_channel_type" NOT NULL,
    "name" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "signing_secret" TEXT,
    "events" TEXT[] NOT NULL DEFAULT ARRAY['incident.opened', 'incident.resolved'],
    "min_severity" "incident_severity",
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "notification_channels_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "notification_channels_id_organization_key" UNIQUE ("id", "organization_id"),
    CONSTRAINT "notification_channels_organization_id_fkey"
        FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "notification_channels_organization_id_idx" ON "notification_channels"("organization_id");

CREATE TABLE "notification_deliveries" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "channel_id" UUID NOT NULL,
    "incident_id" UUID NOT NULL,
    "event" TEXT NOT NULL,
    "dedupe_key" TEXT NOT NULL,
    "status" "notification_status" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error" TEXT,
    "response_status" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMPTZ(3),
    CONSTRAINT "notification_deliveries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "notification_deliveries_channel_dedupe_key" UNIQUE ("channel_id", "dedupe_key"),
    CONSTRAINT "notification_deliveries_organization_id_fkey"
        FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "notification_deliveries_channel_fkey"
        FOREIGN KEY ("channel_id", "organization_id") REFERENCES "notification_channels"("id", "organization_id")
        ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "notification_deliveries_organization_id_created_at_idx" ON "notification_deliveries"("organization_id", "created_at");
CREATE INDEX "notification_deliveries_status_created_at_idx" ON "notification_deliveries"("status", "created_at");

DO $$
DECLARE
    tenant_table TEXT;
    predicate TEXT := $p$organization_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid$p$;
BEGIN
    FOREACH tenant_table IN ARRAY ARRAY['notification_channels', 'notification_deliveries'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tenant_table);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tenant_table);
        EXECUTE format('CREATE POLICY organization_isolation ON %I USING (%s) WITH CHECK (%s)', tenant_table, predicate, predicate);
    END LOOP;
END
$$;

-- The worker looks for waiting deliveries in every workspace, then handles each one inside its own.
CREATE POLICY "outbox_relay_read" ON "notification_deliveries" FOR SELECT
    USING (current_setting('app.outbox_relay', true) = 'on');

GRANT SELECT, INSERT, UPDATE, DELETE ON "notification_channels", "notification_deliveries" TO integris_app;
