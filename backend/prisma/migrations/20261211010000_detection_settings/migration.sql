-- Per-integration detection limits.
ALTER TYPE "incident_category" ADD VALUE 'ERROR_RATE';

CREATE TABLE "detection_settings" (
    "integration_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "settings" JSONB NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "detection_settings_pkey" PRIMARY KEY ("integration_id"),
    CONSTRAINT "detection_settings_integration_id_organization_id_fkey"
        FOREIGN KEY ("integration_id", "organization_id")
        REFERENCES "integrations"("id", "organization_id")
        ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "detection_settings_integration_id_organization_id_key"
ON "detection_settings"("integration_id", "organization_id");

ALTER TABLE "detection_settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "detection_settings" FORCE ROW LEVEL SECURITY;
CREATE POLICY "organization_isolation" ON "detection_settings"
    USING (
        "organization_id" = NULLIF(current_setting('app.current_org_id', true), '')::uuid
    )
    WITH CHECK (
        "organization_id" = NULLIF(current_setting('app.current_org_id', true), '')::uuid
    );

GRANT SELECT, INSERT, UPDATE, DELETE ON "detection_settings" TO integris_app;
