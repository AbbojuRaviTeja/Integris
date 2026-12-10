-- Response shapes observed for each endpoint, and the changes between their versions.
ALTER TYPE "incident_category" ADD VALUE 'SCHEMA_CHANGE';

CREATE TYPE "ResponseSchemaStatus" AS ENUM ('LEARNING', 'CURRENT', 'CANDIDATE', 'SUPERSEDED');

CREATE TABLE "response_schemas" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "integration_id" UUID NOT NULL,
    "environment" "environment" NOT NULL,
    "target_key" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "endpoint" TEXT,
    "version" INTEGER NOT NULL,
    "status" "ResponseSchemaStatus" NOT NULL,
    "shape" JSONB NOT NULL,
    "observations" INTEGER NOT NULL DEFAULT 1,
    "changes" JSONB,
    "classification" TEXT,
    "fingerprint" TEXT,
    "first_seen_at" TIMESTAMPTZ(3) NOT NULL,
    "last_seen_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "response_schemas_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "response_schemas_organization_id_fkey"
        FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")
        ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "response_schemas_integration_id_organization_id_fkey"
        FOREIGN KEY ("integration_id", "organization_id")
        REFERENCES "integrations"("id", "organization_id")
        ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "response_schemas_integration_id_target_key_idx"
ON "response_schemas"("integration_id", "target_key");

CREATE INDEX "response_schemas_organization_id_last_seen_at_idx"
ON "response_schemas"("organization_id", "last_seen_at");

-- One version number per endpoint. Candidates are not versions yet.
CREATE UNIQUE INDEX "response_schemas_version_key"
ON "response_schemas"("integration_id", "target_key", "version")
WHERE "status" <> 'CANDIDATE';

ALTER TABLE "response_schemas" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "response_schemas" FORCE ROW LEVEL SECURITY;
CREATE POLICY "organization_isolation" ON "response_schemas"
    USING (
        "organization_id" = NULLIF(current_setting('app.current_org_id', true), '')::uuid
    )
    WITH CHECK (
        "organization_id" = NULLIF(current_setting('app.current_org_id', true), '')::uuid
    );

GRANT SELECT, INSERT, UPDATE, DELETE ON "response_schemas" TO integris_app;
