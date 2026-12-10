-- Messages for Kafka, saved in the same transaction as the change they describe and
-- published afterwards by the worker (the "transactional outbox" pattern).
CREATE TABLE "outbox_messages" (
    "id" BIGSERIAL NOT NULL,
    "organization_id" UUID NOT NULL,
    "topic" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "outbox_messages_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "outbox_messages_organization_id_fkey"
        FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")
        ON DELETE CASCADE ON UPDATE CASCADE
);

ALTER TABLE "outbox_messages" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "outbox_messages" FORCE ROW LEVEL SECURITY;
CREATE POLICY "organization_isolation" ON "outbox_messages"
    USING (
        "organization_id" = NULLIF(current_setting('app.current_org_id', true), '')::uuid
    )
    WITH CHECK (
        "organization_id" = NULLIF(current_setting('app.current_org_id', true), '')::uuid
    );
-- The publisher works through the messages of every workspace.
CREATE POLICY "outbox_relay_read" ON "outbox_messages" FOR SELECT
    USING (current_setting('app.outbox_relay', true) = 'on');
CREATE POLICY "outbox_relay_delete" ON "outbox_messages" FOR DELETE
    USING (current_setting('app.outbox_relay', true) = 'on');

GRANT SELECT, INSERT, DELETE ON "outbox_messages" TO integris_app;
GRANT USAGE, SELECT ON SEQUENCE "outbox_messages_id_seq" TO integris_app;
