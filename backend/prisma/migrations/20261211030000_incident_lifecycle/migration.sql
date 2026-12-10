-- New lifecycle stages. Renaming converts existing incidents and their history in place.
ALTER TYPE "incident_status" RENAME VALUE 'OPEN' TO 'DETECTED';
ALTER TYPE "incident_status" RENAME VALUE 'ACKNOWLEDGED' TO 'INVESTIGATING';
ALTER TYPE "incident_status" RENAME VALUE 'MONITORING' TO 'IDENTIFIED';
ALTER TYPE "incident_status" ADD VALUE 'REOPENED';

-- Locks already prevent this, but resolve any duplicates before the rule is enforced.
UPDATE "incidents" AS older
SET "status" = 'RESOLVED', "resolved_at" = CURRENT_TIMESTAMP
WHERE "status" <> 'RESOLVED'
  AND EXISTS (
    SELECT 1 FROM "incidents" AS newer
    WHERE newer."organization_id" = older."organization_id"
      AND newer."integration_id" = older."integration_id"
      AND newer."environment" = older."environment"
      AND newer."group_key" = older."group_key"
      AND newer."status" <> 'RESOLVED'
      AND (newer."last_seen_at", newer."id") > (older."last_seen_at", older."id")
  );

-- The database itself refuses a second unresolved incident for the same problem.
CREATE UNIQUE INDEX "incidents_one_unresolved_per_group"
ON "incidents"("organization_id", "integration_id", "environment", "group_key")
WHERE "status" <> 'RESOLVED';
