# Analytics with ClickHouse

The Analytics page answers questions about many calls at once: how many, how many failed,
how slow. These come from ClickHouse. It is optional.

## Two databases, two jobs

Think of a bank. The teller needs to find your one account and change it safely. The
yearly report needs to add up one column across millions of rows.

|                   | PostgreSQL                                   | ClickHouse                              |
| ----------------- | -------------------------------------------- | --------------------------------------- |
| Good at           | Finding and changing single rows, safely     | Adding up millions of rows quickly      |
| Stores a table    | Row by row                                   | Column by column                        |
| Holds in Integris | Users, keys, integrations, incidents, events | A copy of events, for charts            |
| Is the truth      | Yes                                          | No. It can be rebuilt from nothing lost |

Column storage helps because "average latency" only needs to read the latency column, not
whole rows.

Users, passwords, keys and incidents never go to ClickHouse. Incident figures on the
Analytics page come from PostgreSQL.

## Run it

```bash
docker compose --profile analytics up -d
```

Add to `.env`, then restart the API and the worker:

```text
CLICKHOUSE_URL=http://integris:integris-local@127.0.0.1:8123/integris
```

Only events received after this are in analytics.

## How events get there

```text
worker saves events ── same transaction ──> analytics_outbox (PostgreSQL)
                                                  │  every 2 s, up to 5,000 rows
                                                  v
                                            ClickHouse events
                                                  │  materialized view, on insert
                                                  v
                                            events_per_minute
```

- **Outbox.** An event and its "please copy me" row are saved together, so none is
  forgotten. The row is deleted only after ClickHouse has the event.
- **Batches.** ClickHouse is slow with many tiny inserts and fast with a few large ones.
- **Eventual consistency.** Analytics is a few seconds behind. The dashboard and incidents
  are not, because they read PostgreSQL.

## Table design

**`events`**, one row per call.

| Choice                                                  | Why                                                               |
| ------------------------------------------------------- | ----------------------------------------------------------------- |
| Partitioned by month                                    | A whole old month can be dropped at once                          |
| Sorted by workspace, environment, time, integration, ID | Every query names a workspace and a time range, so little is read |
| `ReplacingMergeTree`                                    | A row inserted twice is eventually merged into one                |
| Kept 90 days                                            | Old rows are removed automatically (TTL)                          |
| `LowCardinality` for repeated words                     | "PRODUCTION" is stored once, not millions of times                |

**`events_per_minute`** is filled by a **materialized view**: each insert into `events` is
also summed per minute. A 30-day chart then reads one row per minute and endpoint instead
of every call.

If a copy is retried, the same event can be inserted twice. Counts stay right because they
count distinct event IDs. Latency percentiles may weigh that event twice, which hardly
moves them.

## Percentiles

p95 = 400 ms means 95 of 100 calls were faster than 400 ms. It shows what unlucky users
experience, which an average hides. ClickHouse estimates percentiles (t-digest), so they
can differ slightly from an exact calculation.

## APIs

All need sign-in and accept `environment` and `range` (`1h`, `24h`, `7d`, `30d`).

| Route                          | Answers                                      |
| ------------------------------ | -------------------------------------------- |
| `/v1/analytics/overview`       | Requests, error rate, p50/p95/p99, incidents |
| `/v1/analytics/request-volume` | Requests and failures over time              |
| `/v1/analytics/latency`        | Percentiles over time                        |
| `/v1/analytics/errors`         | Counts by status code and error type         |
| `/v1/analytics/providers`      | Reliability of each provider                 |
| `/v1/analytics/endpoints`      | Reliability of each operation, worst first   |

## Keeping workspaces apart

PostgreSQL enforces this itself (row-level security). ClickHouse does not, so every query
in [analytics.service.ts](../../backend/src/analytics/analytics.service.ts) filters by
workspace, with values passed as parameters. A test checks that a second workspace sees
nothing.

## When ClickHouse is down

Tried by hand: events were still accepted and processed, the Analytics page said it was
unavailable, and about 20 seconds after ClickHouse returned the missing events appeared.
While it is down, `analytics_outbox` grows in PostgreSQL.

## Limits

- Deleting an integration does not delete its rows in ClickHouse. They expire after 90
  days and are shown as "Deleted integration".
- One ClickHouse server, with no copy. If its disk is lost, analytics history is lost;
  PostgreSQL still has the events.
- Without ClickHouse, the dashboard still works from PostgreSQL. ClickHouse is worth
  running once those queries become slow.
