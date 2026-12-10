-- Events waiting to be copied to ClickHouse. Written in the same transaction as the event,
-- so none is missed, and deleted once ClickHouse has it.
CREATE TABLE "analytics_outbox" (
    "id" BIGSERIAL NOT NULL,
    "organization_id" UUID NOT NULL,
    "event" JSONB NOT NULL,
    CONSTRAINT "analytics_outbox_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "analytics_outbox_organization_id_fkey"
        FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")
        ON DELETE CASCADE ON UPDATE CASCADE
);

ALTER TABLE "analytics_outbox" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "analytics_outbox" FORCE ROW LEVEL SECURITY;
CREATE POLICY "organization_isolation" ON "analytics_outbox"
    USING (
        "organization_id" = NULLIF(current_setting('app.current_org_id', true), '')::uuid
    )
    WITH CHECK (
        "organization_id" = NULLIF(current_setting('app.current_org_id', true), '')::uuid
    );
-- The exporter works through the events of every workspace.
CREATE POLICY "outbox_relay_read" ON "analytics_outbox" FOR SELECT
    USING (current_setting('app.outbox_relay', true) = 'on');
CREATE POLICY "outbox_relay_delete" ON "analytics_outbox" FOR DELETE
    USING (current_setting('app.outbox_relay', true) = 'on');

GRANT SELECT, INSERT, DELETE ON "analytics_outbox" TO integris_app;
GRANT USAGE, SELECT ON SEQUENCE "analytics_outbox_id_seq" TO integris_app;
