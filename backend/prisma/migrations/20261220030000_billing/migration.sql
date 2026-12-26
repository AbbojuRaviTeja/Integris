CREATE TYPE "plan" AS ENUM ('FREE', 'STARTER', 'GROWTH', 'ENTERPRISE');

ALTER TABLE "organizations"
    ADD COLUMN "plan" "plan" NOT NULL DEFAULT 'FREE',
    ADD COLUMN "stripe_customer_id" TEXT,
    ADD COLUMN "stripe_subscription_id" TEXT,
    ADD COLUMN "subscription_status" TEXT,
    ADD COLUMN "current_period_end" TIMESTAMPTZ(3);
CREATE UNIQUE INDEX "organizations_stripe_customer_id_key" ON "organizations"("stripe_customer_id");

CREATE TABLE "usage_counters" (
    "organization_id" UUID NOT NULL,
    "period" TEXT NOT NULL,
    "events" BIGINT NOT NULL DEFAULT 0,
    CONSTRAINT "usage_counters_pkey" PRIMARY KEY ("organization_id", "period"),
    CONSTRAINT "usage_counters_organization_id_fkey"
        FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
ALTER TABLE "usage_counters" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "usage_counters" FORCE ROW LEVEL SECURITY;
CREATE POLICY "organization_isolation" ON "usage_counters"
    USING ("organization_id" = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
    WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

-- Not tied to one workspace: a message is recorded before its workspace is looked up.
CREATE TABLE "billing_events" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "billing_events_pkey" PRIMARY KEY ("id")
);

GRANT SELECT, INSERT, UPDATE, DELETE ON "usage_counters" TO integris_app;
GRANT SELECT, INSERT ON "billing_events" TO integris_app;

-- Payment provider messages carry a customer id, not a workspace id. Only the code that has
-- verified the message's signature switches this on, for the length of one transaction.
CREATE POLICY "billing_webhook_select" ON "organizations" FOR SELECT
    USING (current_setting('app.billing_webhook', true) = 'on');
CREATE POLICY "billing_webhook_update" ON "organizations" FOR UPDATE
    USING (current_setting('app.billing_webhook', true) = 'on')
    WITH CHECK (current_setting('app.billing_webhook', true) = 'on');
