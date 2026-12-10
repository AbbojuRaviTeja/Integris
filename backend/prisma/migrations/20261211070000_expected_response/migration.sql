-- A shape a person gave as the expected one. Responses are compared with it, and it is
-- never replaced by what is observed.
ALTER TABLE "response_schemas" ADD COLUMN "pinned" BOOLEAN NOT NULL DEFAULT false;
