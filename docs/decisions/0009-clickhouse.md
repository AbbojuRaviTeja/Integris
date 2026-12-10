# 9. Copy events to ClickHouse for analytics

## Problem

Charts add up very many rows. PostgreSQL can do it, but those queries compete with accepting and processing events, and get slower as the table grows.

## Decision

When `CLICKHOUSE_URL` is set, copy each event to ClickHouse and answer the Analytics page from there. PostgreSQL stays the source of truth. The dashboard and incidents keep reading PostgreSQL.

## Alternatives

- **Only PostgreSQL**, with summary tables kept up to date by hand. One database fewer, more code.
- **TimescaleDB.** Stays inside PostgreSQL, but changes how the main database is run.
- **Write to both from the worker.** Simpler, but an event is lost from analytics whenever ClickHouse is down.

## Trade-offs

- Large totals do not slow down the main database.
- Analytics is a few seconds behind.
- Another server to run, needing about 1 GB of memory.
- ClickHouse has no row-level security, so every query must filter by workspace itself.
- Deleting an integration leaves its rows until they expire after 90 days.

More: [Analytics](../system-design/clickhouse-design.md).
