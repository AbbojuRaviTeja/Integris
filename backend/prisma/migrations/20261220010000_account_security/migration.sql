-- Email confirmation, "sign out everywhere", one-time email links and a usable audit log.

ALTER TABLE "users"
    ADD COLUMN "email_verified_at" timestamptz(3),
    ADD COLUMN "sessions_revoked_at" timestamptz(3);

CREATE TABLE "user_tokens" (
    "id" uuid NOT NULL DEFAULT gen_random_uuid(),
    "user_id" uuid NOT NULL,
    "purpose" text NOT NULL,
    "token_hash" text NOT NULL,
    "expires_at" timestamptz(3) NOT NULL,
    "used_at" timestamptz(3),
    "created_at" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_tokens_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "user_tokens_purpose_check" CHECK ("purpose" IN ('PASSWORD_RESET', 'EMAIL_VERIFICATION'))
);

CREATE UNIQUE INDEX "user_tokens_token_hash_key" ON "user_tokens"("token_hash");
CREATE INDEX "user_tokens_user_id_purpose_idx" ON "user_tokens"("user_id", "purpose");
ALTER TABLE "user_tokens" ADD CONSTRAINT "user_tokens_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

GRANT SELECT, INSERT, UPDATE, DELETE ON "user_tokens" TO integris_app;

ALTER TABLE "audit_logs"
    ADD COLUMN "details" jsonb,
    ADD COLUMN "ip_address" text;

-- The audit log is append-only for the application: a stolen session cannot erase its tracks.
-- Deleting a whole organization still removes its entries (a foreign-key cascade is not
-- an application statement).
REVOKE UPDATE, DELETE ON "audit_logs" FROM integris_app;
