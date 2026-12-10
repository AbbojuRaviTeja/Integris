ALTER TABLE "users"
ADD COLUMN "totp_secret" TEXT,
ADD COLUMN "totp_enabled_at" TIMESTAMPTZ(3),
ADD COLUMN "totp_last_step" INTEGER,
ADD COLUMN "recovery_code_hashes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
