/**
 * The ClickHouse tables. `events` holds every call; `events_per_minute` is a running
 * summary that ClickHouse updates by itself on each insert (a materialized view), so
 * charts do not have to read every event.
 */
export const createStatements = [
  `CREATE TABLE IF NOT EXISTS events (
     organization_id UUID,
     integration_id UUID,
     event_id String,
     environment LowCardinality(String),
     provider LowCardinality(String),
     operation String,
     endpoint String,
     method LowCardinality(String),
     status_code UInt16,
     error_type LowCardinality(String),
     failed UInt8,
     succeeded UInt8,
     latency_ms Nullable(UInt32),
     timestamp DateTime64(3, 'UTC')
   )
   -- An event sent twice has the same sorting key, and ClickHouse later keeps one.
   ENGINE = ReplacingMergeTree
   -- One partition per month, so old months are dropped cheaply.
   PARTITION BY toYYYYMM(timestamp)
   -- Rows are stored in this order: every query starts with the workspace.
   ORDER BY (organization_id, environment, timestamp, integration_id, event_id)
   TTL toDateTime(timestamp) + INTERVAL 90 DAY`,

  `CREATE TABLE IF NOT EXISTS events_per_minute (
     organization_id UUID,
     environment LowCardinality(String),
     minute DateTime('UTC'),
     integration_id UUID,
     provider LowCardinality(String),
     operation String,
     endpoint String,
     -- Counted by event ID, so an event inserted twice is still counted once.
     requests AggregateFunction(uniqExact, String),
     failures AggregateFunction(uniqExactIf, String, UInt8),
     successes AggregateFunction(uniqExactIf, String, UInt8),
     latency AggregateFunction(quantilesTDigest(0.5, 0.95, 0.99), Nullable(UInt32))
   )
   ENGINE = AggregatingMergeTree
   PARTITION BY toYYYYMM(minute)
   ORDER BY (organization_id, environment, minute, integration_id, provider, operation, endpoint)
   TTL minute + INTERVAL 90 DAY`,

  `CREATE MATERIALIZED VIEW IF NOT EXISTS events_per_minute_mv TO events_per_minute AS
   SELECT
     organization_id,
     environment,
     toStartOfMinute(toDateTime(timestamp, 'UTC')) AS minute,
     integration_id,
     provider,
     operation,
     endpoint,
     uniqExactState(event_id) AS requests,
     uniqExactIfState(event_id, failed) AS failures,
     uniqExactIfState(event_id, succeeded) AS successes,
     quantilesTDigestState(0.5, 0.95, 0.99)(latency_ms) AS latency
   FROM events
   GROUP BY organization_id, environment, minute, integration_id, provider, operation, endpoint`,
];
