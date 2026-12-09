ALTER TABLE "api_keys"
ADD COLUMN "name" TEXT NOT NULL DEFAULT 'API key';

ALTER TABLE "api_keys"
ALTER COLUMN "name" DROP DEFAULT;

CREATE TABLE "organization_invites" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "role" "organization_role" NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "accepted_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "invited_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "organization_invites_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "organization_invites_organization_id_fkey"
        FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")
        ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "organization_invites_invited_by_id_fkey"
        FOREIGN KEY ("invited_by_id") REFERENCES "users"("id")
        ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE TABLE "incident_status_history" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "incident_id" UUID NOT NULL,
    "from_status" "incident_status",
    "to_status" "incident_status" NOT NULL,
    "changed_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "incident_status_history_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "incident_status_history_organization_id_fkey"
        FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")
        ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "incident_status_history_incident_id_organization_id_fkey"
        FOREIGN KEY ("incident_id", "organization_id")
        REFERENCES "incidents"("id", "organization_id")
        ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "incident_status_history_changed_by_id_fkey"
        FOREIGN KEY ("changed_by_id") REFERENCES "users"("id")
        ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "organization_invites_token_hash_key"
ON "organization_invites"("token_hash");

CREATE INDEX "organization_invites_organization_id_email_accepted_at_idx"
ON "organization_invites"("organization_id", "email", "accepted_at");

CREATE INDEX "incident_status_history_organization_id_incident_id_created_at_idx"
ON "incident_status_history"("organization_id", "incident_id", "created_at");

ALTER TABLE "organization_invites" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "organization_invites" FORCE ROW LEVEL SECURITY;
CREATE POLICY "organization_isolation" ON "organization_invites"
    USING (
        "organization_id" = NULLIF(current_setting('app.current_org_id', true), '')::uuid
    )
    WITH CHECK (
        "organization_id" = NULLIF(current_setting('app.current_org_id', true), '')::uuid
    );
CREATE POLICY "invitation_token_lookup" ON "organization_invites"
    FOR SELECT
    USING (
        "token_hash" = NULLIF(current_setting('app.current_invitation_token_hash', true), '')
    );

ALTER TABLE "incident_status_history" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "incident_status_history" FORCE ROW LEVEL SECURITY;
CREATE POLICY "organization_isolation" ON "incident_status_history"
    USING (
        "organization_id" = NULLIF(current_setting('app.current_org_id', true), '')::uuid
    )
    WITH CHECK (
        "organization_id" = NULLIF(current_setting('app.current_org_id', true), '')::uuid
    );

CREATE POLICY "api_key_hash_lookup" ON "api_keys"
    FOR SELECT
    USING (
        "key_hash" = NULLIF(current_setting('app.current_api_key_hash', true), '')
    );
