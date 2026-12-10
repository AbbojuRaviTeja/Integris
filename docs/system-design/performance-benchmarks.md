# Performance benchmarks

Measured on 11 December 2026. Every number here came from a run of the scripts in [load-tests](../../load-tests/README.md).

## Read this first

These show how Integris behaves on **one laptop**, not what it can do on servers.

- Intel i5-1135G7 (4 cores, 8 threads), 8 GB of memory, Windows 11.
- PostgreSQL, Redis, Redpanda and ClickHouse ran in Docker. The load generator (k6) ran in Docker too, so it competed with Integris for the same processor.
- One API process and one worker process.
- Each result is a single run. A second run can easily differ by 20% or more.

## Words used

- **p50, p95, p99:** 50, 95 or 99 of every 100 requests were answered at least this fast.
- **Accepted per second:** events the API took in.
- **Stored per second:** events the worker saved, averaged until it finished the last one.
- **Peak waiting:** the most batches queued at once (queue lag).

Each request carries 10 events.

## Receiving and processing events

| Run                | Senders  | Requests/s | Accepted/s | Stored/s | p50     | p95     | p99     | Refused | Peak waiting |
| ------------------ | -------- | ---------- | ---------- | -------- | ------- | ------- | ------- | ------- | ------------ |
| Baseline, 30 s     | 1        | 6          | 43         | 43       | 38 ms   | 95 ms   | 476 ms  | 0%      | 0            |
| Load, 1 min        | 20       | 54         | 501        | 257      | 226 ms  | 555 ms  | 1.0 s   | 0%      | 2,059        |
| Stress, 80 s       | up to 200 | 49        | 368        | 234      | 2.2 s   | 4.0 s   | 4.9 s   | 11.7%   | 2,052        |
| Spike              | 5→150→5  | 31         | 225        | 182      | 2.5 s   | 3.5 s   | 3.7 s   | 1.6%    | 671          |
| Soak, 5 min        | 5        | 34         | 323        | 295      | 35 ms   | 98 ms   | 227 ms  | 0%      | 1,445        |
| Load through Kafka | 20       | 70         | 675        | 149      | 149 ms  | 408 ms  | 678 ms  | 0%      | 3,511        |
| Load, half failing | 20       | 33         | 267        | 50       | 342 ms  | 1.5 s   | 2.4 s   | 0%      | 1,794        |

**In every run, every accepted event was stored.** Refused requests got `503`, which the SDK retries.

| Run                | Worker needed after sending stopped | API processor / memory | Worker processor / memory | Database connections |
| ------------------ | ----------------------------------- | ---------------------- | ------------------------- | -------------------- |
| Baseline           | 1 s                                 | 0.13 cores / 60 MB     | 0.23 cores / 78 MB        | 5                    |
| Load               | 61 s                                | 0.35 / 154 MB          | 0.77 / 153 MB             | 15                   |
| Stress             | 56 s                                | 0.37 / 146 MB          | 0.74 / 165 MB             | 15                   |
| Spike              | 18 s                                | 0.29 / 99 MB           | 0.62 / 201 MB             | 15                   |
| Soak               | 29 s                                | 0.33 / 277 MB          | 0.79 / 278 MB             | 10                   |
| Load through Kafka | 222 s                               | 0.17 / 339 MB          | 0.46 / 209 MB             | 17                   |
| Load, half failing | 327 s                               | 0.07 / 218 MB          | 0.43 / 225 MB             | 15                   |

Memory is the highest value seen; processor is the average, where 1 means one core always busy.

## What the numbers say

**The worker is the limit.** The API accepts about twice as fast as one worker stores. Short bursts are fine because the queue absorbs them. Traffic that stays higher makes the queue grow until the API starts refusing; the answer is [more workers](#more-workers).

**Under too much load, it refuses rather than loses.** In the stress and spike runs, the API ran out of free database connections and asked senders to retry.

**Kafka was slower to process here, for a known reason.** The test sends everything for one integration, so it all lands in one partition and is processed one batch at a time (a [hot partition](scalability.md#hot-partitions)). Traffic spread over many integrations would use all six partitions. That was not measured.

**Failures are much more expensive than successes.** Each failing event is checked against incidents one at a time, and only one batch per integration can do that at once.

**Memory over five minutes** peaked higher than in the short runs. Five minutes is too short to say whether it would keep growing.

## Two bugs these tests found

Both are fixed, and each has a test.

**1. Overload looked like a crash.** When every database connection was busy, the API answered `500`. It now answers `503`, meaning "retry later". In the stress run before the fix, 809 requests got `500`.

**2. The worker almost stopped during outages.** Batches with several kinds of failure locked incidents in different orders and waited for each other (a deadlock). With the same queue of waiting batches, measured for 60 seconds each:

| Version                   | Batches processed per second |
| ------------------------- | ---------------------------- |
| Before                    | 0.5                          |
| One lock per integration  | 5.9, with no deadlocks       |

The runs without failures were measured before this second fix. They never take that lock.

## After the speed-up

Later the same day the worker was changed to save each batch with far fewer database queries, and the API to stop writing to the same row on every request. Same load tests, before and after:

| Load, half the events failing | Before | After   |
| ----------------------------- | ------ | ------- |
| Events accepted per second    | 267    | 735     |
| Events stored per second      | 50     | 125     |
| p95 request time              | 1.5 s  | 322 ms  |

| Load, no failures             | Before | After   |
| ----------------------------- | ------ | ------- |
| Events accepted per second    | 501    | 919     |
| Events stored per second      | 257    | 543     |
| p95 request time              | 555 ms | 191 ms  |

One run of the second test, made while the laptop was busy with other things, stored only 236 per second. Treat single numbers as rough.

The tables above this section were measured before the change.

## More workers

Load with no failures:

| Workers | Accepted/s | Stored/s | Most batches waiting | Time to catch up afterwards |
| ------- | ---------- | -------- | -------------------- | --------------------------- |
| 1       | 919        | 543      | 3,298                | 46 s                        |
| 3       | 742        | 732      | 492                  | 1 s                         |

Three workers stored events as fast as they arrived, so their limit was not reached. They also took processor time from the API and the load generator on the same laptop, which is why less was sent.

## Reading data

Median of 20 requests, with generated rows spread over 24 hours in one workspace:

| Page                                      | 100,000 events | 1,000,000 events |
| ----------------------------------------- | -------------- | ---------------- |
| Dashboard, from PostgreSQL                | 356 ms         | 1.8 s            |
| Dashboard, from the cache                 | 15 ms          | 16 ms            |
| Analytics overview, from ClickHouse       | 85 ms          | 546 ms           |
| Analytics request volume, from ClickHouse | 65 ms          | 430 ms           |
| Analytics endpoints, from ClickHouse      | 89 ms          | 465 ms           |

The dashboard's database time grows with the number of events, which is what the [cache](caching.md) hides. At a million events it is also getting close to the 5-second limit for one database transaction, so a few times more would need summary tables or reading the dashboard from ClickHouse.

The pages are not doing identical work, so this is not a straight contest between the two databases.

## Not measured

- More than one API under load.
- More than one machine.
- Kafka with traffic spread over many integrations.
- Runs longer than five minutes.
- Real network delay between the parts.

## Run it yourself

```bash
node load-tests/run.mjs load
node load-tests/queries.mjs 100000
```
