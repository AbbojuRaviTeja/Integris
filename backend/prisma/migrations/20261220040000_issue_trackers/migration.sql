CREATE TYPE "issue_provider" AS ENUM ('GITHUB', 'JIRA');

CREATE TABLE "issue_trackers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "provider" "issue_provider" NOT NULL,
    "project" TEXT NOT NULL,
    "base_url" TEXT,
    "account_email" TEXT,
    "token" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "issue_trackers_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "issue_trackers_organization_id_provider_key" UNIQUE ("organization_id", "provider"),
    CONSTRAINT "issue_trackers_organization_id_fkey"
        FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "issue_links" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "incident_id" UUID NOT NULL,
    "provider" "issue_provider" NOT NULL,
    "external_id" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "issue_links_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "issue_links_incident_id_provider_key" UNIQUE ("incident_id", "provider"),
    CONSTRAINT "issue_links_organization_id_fkey"
        FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

DO $$
DECLARE
    tenant_table TEXT;
    predicate TEXT := $p$organization_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid$p$;
BEGIN
    FOREACH tenant_table IN ARRAY ARRAY['issue_trackers', 'issue_links'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tenant_table);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tenant_table);
        EXECUTE format('CREATE POLICY organization_isolation ON %I USING (%s) WITH CHECK (%s)', tenant_table, predicate, predicate);
    END LOOP;
END
$$;

GRANT SELECT, INSERT, UPDATE, DELETE ON "issue_trackers", "issue_links" TO integris_app;
