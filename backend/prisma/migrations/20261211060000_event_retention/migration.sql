-- Lets the worker delete old events of every workspace without being able to read them.
-- Row-level security stays in force for everything else it does. Events that belong to an
-- incident are kept, because they are its evidence.
CREATE FUNCTION delete_old_events(older_than timestamptz, most integer)
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
    WITH old AS (
        SELECT e.id
        FROM api_events e
        WHERE e.timestamp < older_than
          AND NOT EXISTS (
              SELECT 1 FROM incident_events i
              WHERE i.organization_id = e.organization_id AND i.event_id = e.event_id
          )
        LIMIT most
    ),
    gone AS (
        DELETE FROM api_events WHERE id IN (SELECT id FROM old) RETURNING 1
    )
    SELECT count(*)::integer FROM gone
$$;

REVOKE ALL ON FUNCTION delete_old_events(timestamptz, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION delete_old_events(timestamptz, integer) TO integris_app;

-- A very small index that suits a column which mostly grows with time.
CREATE INDEX "api_events_timestamp_brin" ON "api_events" USING brin ("timestamp");

CREATE INDEX IF NOT EXISTS "incident_events_organization_id_event_id_idx"
    ON "incident_events" ("organization_id", "event_id");
