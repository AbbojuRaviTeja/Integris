-- CreateEnum
CREATE TYPE "organization_role" AS ENUM ('OWNER', 'ADMIN', 'DEVELOPER', 'VIEWER');

-- CreateEnum
CREATE TYPE "environment" AS ENUM ('DEVELOPMENT', 'STAGING', 'PRODUCTION');

-- CreateEnum
CREATE TYPE "integration_status" AS ENUM ('HEALTHY', 'DEGRADED', 'FAILING', 'DISABLED');

-- CreateEnum
CREATE TYPE "incident_category" AS ENUM ('AUTHENTICATION', 'PERMISSION', 'RATE_LIMIT', 'PROVIDER_SERVER_ERROR', 'TIMEOUT', 'DNS', 'TLS', 'CONNECTION', 'UNEXPECTED_STATUS', 'HIGH_LATENCY', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "incident_severity" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "incident_status" AS ENUM ('OPEN', 'ACKNOWLEDGED', 'MONITORING', 'RESOLVED');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "organizations" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "organizations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "memberships" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "organization_role" NOT NULL DEFAULT 'VIEWER',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "memberships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "integrations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "environment" "environment" NOT NULL DEFAULT 'DEVELOPMENT',
    "status" "integration_status" NOT NULL DEFAULT 'HEALTHY',
    "monitoring_enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "integrations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "integration_configs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "integration_id" UUID NOT NULL,
    "config" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "integration_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "api_keys" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "integration_id" UUID,
    "key_hash" TEXT NOT NULL,
    "prefix" TEXT NOT NULL,
    "scopes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "expires_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "last_used_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "api_keys_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "api_endpoints" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "integration_id" UUID NOT NULL,
    "method" TEXT NOT NULL,
    "endpoint" TEXT NOT NULL,
    "expected_status" INTEGER,
    "enabled" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "api_endpoints_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "api_events" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "integration_id" UUID NOT NULL,
    "event_id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "method" TEXT,
    "endpoint" TEXT,
    "status_code" INTEGER,
    "latency_ms" INTEGER,
    "error_type" TEXT,
    "timestamp" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "environment" "environment" NOT NULL,
    "trace_id" TEXT,

    CONSTRAINT "api_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "incidents" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "integration_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "category" "incident_category" NOT NULL,
    "severity" "incident_severity" NOT NULL,
    "status" "incident_status" NOT NULL DEFAULT 'OPEN',
    "environment" "environment" NOT NULL,
    "group_key" TEXT NOT NULL,
    "first_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMPTZ(3),

    CONSTRAINT "incidents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "incident_events" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "incident_id" UUID NOT NULL,
    "event_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "incident_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "actor_id" UUID,
    "action" TEXT NOT NULL,
    "resource_type" TEXT NOT NULL,
    "resource_id" TEXT,
    "timestamp" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "organizations_slug_key" ON "organizations"("slug");

-- CreateIndex
CREATE INDEX "memberships_user_id_idx" ON "memberships"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "memberships_organization_user_key" ON "memberships"("organization_id", "user_id");

-- CreateIndex
CREATE INDEX "integrations_organization_id_status_idx" ON "integrations"("organization_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "integrations_id_organization_key" ON "integrations"("id", "organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "integrations_organization_name_key" ON "integrations"("organization_id", "name");

-- CreateIndex
CREATE INDEX "integration_configs_organization_id_idx" ON "integration_configs"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "integration_configs_integration_version_key" ON "integration_configs"("integration_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "api_keys_key_hash_key" ON "api_keys"("key_hash");

-- CreateIndex
CREATE INDEX "api_keys_organization_id_revoked_at_idx" ON "api_keys"("organization_id", "revoked_at");

-- CreateIndex
CREATE INDEX "api_keys_organization_id_integration_id_idx" ON "api_keys"("organization_id", "integration_id");

-- CreateIndex
CREATE INDEX "api_endpoints_organization_id_idx" ON "api_endpoints"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "api_endpoints_integration_method_endpoint_key" ON "api_endpoints"("integration_id", "method", "endpoint");

-- CreateIndex
CREATE INDEX "api_events_organization_id_timestamp_idx" ON "api_events"("organization_id", "timestamp");

-- CreateIndex
CREATE INDEX "api_events_integration_id_timestamp_idx" ON "api_events"("integration_id", "timestamp");

-- CreateIndex
CREATE INDEX "api_events_organization_id_integration_id_environment_times_idx" ON "api_events"("organization_id", "integration_id", "environment", "timestamp");

-- CreateIndex
CREATE UNIQUE INDEX "api_events_organization_event_key" ON "api_events"("organization_id", "event_id");

-- CreateIndex
CREATE INDEX "incidents_organization_id_status_last_seen_at_idx" ON "incidents"("organization_id", "status", "last_seen_at");

-- CreateIndex
CREATE INDEX "incidents_organization_id_integration_id_category_environme_idx" ON "incidents"("organization_id", "integration_id", "category", "environment", "status");

-- CreateIndex
CREATE INDEX "incidents_organization_id_group_key_status_idx" ON "incidents"("organization_id", "group_key", "status");

-- CreateIndex
CREATE UNIQUE INDEX "incidents_id_organization_key" ON "incidents"("id", "organization_id");

-- CreateIndex
CREATE INDEX "incident_events_organization_id_idx" ON "incident_events"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "incident_events_incident_event_key" ON "incident_events"("incident_id", "event_id");

-- CreateIndex
CREATE INDEX "audit_logs_organization_id_timestamp_idx" ON "audit_logs"("organization_id", "timestamp");

-- CreateIndex
CREATE INDEX "audit_logs_actor_id_timestamp_idx" ON "audit_logs"("actor_id", "timestamp");

-- AddForeignKey
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integrations" ADD CONSTRAINT "integrations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integration_configs" ADD CONSTRAINT "integration_configs_integration_id_organization_id_fkey" FOREIGN KEY ("integration_id", "organization_id") REFERENCES "integrations"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_integration_id_organization_id_fkey" FOREIGN KEY ("integration_id", "organization_id") REFERENCES "integrations"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "api_endpoints" ADD CONSTRAINT "api_endpoints_integration_id_organization_id_fkey" FOREIGN KEY ("integration_id", "organization_id") REFERENCES "integrations"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "api_events" ADD CONSTRAINT "api_events_integration_id_organization_id_fkey" FOREIGN KEY ("integration_id", "organization_id") REFERENCES "integrations"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "api_events" ADD CONSTRAINT "api_events_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_integration_id_organization_id_fkey" FOREIGN KEY ("integration_id", "organization_id") REFERENCES "integrations"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incident_events" ADD CONSTRAINT "incident_events_incident_id_organization_id_fkey" FOREIGN KEY ("incident_id", "organization_id") REFERENCES "incidents"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incident_events" ADD CONSTRAINT "incident_events_organization_id_event_id_fkey" FOREIGN KEY ("organization_id", "event_id") REFERENCES "api_events"("organization_id", "event_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Tenant-owned records require an organization context for every read and write.
DO $$
DECLARE
    tenant_table TEXT;
    tenant_predicate TEXT := $policy$organization_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid$policy$;
BEGIN
    FOREACH tenant_table IN ARRAY ARRAY[
        'memberships',
        'integrations',
        'integration_configs',
        'api_keys',
        'api_endpoints',
        'api_events',
        'incidents',
        'incident_events',
        'audit_logs'
    ] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tenant_table);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tenant_table);
        EXECUTE format(
            'CREATE POLICY organization_isolation ON %I USING (%s) WITH CHECK (%s)',
            tenant_table,
            tenant_predicate,
            tenant_predicate
        );
    END LOOP;
END
$$;

ALTER TABLE "organizations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "organizations" FORCE ROW LEVEL SECURITY;
CREATE POLICY organization_isolation ON "organizations"
    USING ("id" = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
    WITH CHECK ("id" = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO integris_app;
