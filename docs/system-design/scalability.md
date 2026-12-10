# Scalability and system design

The ideas behind how Integris handles more traffic and survives failures. Each one says what it means, what goes wrong without it, where it is used, an example, how it is tested and what it costs.

Speed and limits that were actually measured are in [performance benchmarks](performance-benchmarks.md). Integris has only been measured on one laptop, so nothing here claims it has been proven at large scale.

## At a glance

| Idea                                              | In Integris                     |
| ------------------------------------------------- | ------------------------------- |
| [Scaling](#scaling)                               | Yes; 1 and 3 workers measured   |
| [Stateless APIs](#stateless-apis)                 | Yes                             |
| [Load balancing](#load-balancing)                 | In the production setup         |
| [Event-driven processing](#event-driven)          | Yes                             |
| [Partitioning](#partitioning)                     | With Kafka                      |
| [Hot partitions](#hot-partitions)                 | Possible, **not handled**       |
| [Consumer groups](#consumer-groups)               | With Kafka                      |
| [Queue lag](#queue-lag)                           | Reported                        |
| [Backpressure](#backpressure)                     | Yes                             |
| [Idempotency](#idempotency)                       | Yes                             |
| [Retries, backoff and jitter](#retries)           | Yes                             |
| [Dead-letter queues](#dead-letter-queues)         | Yes                             |
| [Transactions](#transactions)                     | Yes                             |
| [Distributed locking](#distributed-locking)       | Yes                             |
| [Transactional outbox](#transactional-outbox)     | Yes                             |
| [Eventual consistency](#eventual-consistency)     | Analytics and cached dashboard  |
| [Cache invalidation](#cache-invalidation)         | Yes                             |
| [Connection pooling](#connection-pooling)         | Yes, size can be set            |
| [Graceful degradation](#graceful-degradation)     | Yes                             |
| [Circuit breakers](#circuit-breakers)             | For ClickHouse                  |

## Scaling

**What it is.** Handling more work. _Vertical_ scaling is a bigger machine. _Horizontal_ scaling is more copies of a program.

**Problem.** One process can only do so much.

**Where.** The API and the worker are separate processes, so each can be copied on its own:

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml up -d --scale api=2 --scale worker=3
```

**Example.** Events pile up while the API is mostly idle: start more workers, not more APIs.

**Test.** `node load-tests/run.mjs load --workers=3`. On one laptop, one worker stored about 540 events a second and fell behind; three kept up with everything sent. [Numbers](performance-benchmarks.md#more-workers).

**Trade-off.** All copies share one PostgreSQL. Adding workers eventually just moves the queue to the database, and each copy uses up to `DATABASE_POOL_SIZE` of its connections.

## Stateless APIs

**What it is.** The API keeps nothing in its own memory that the next request needs.

**Problem.** If counters lived in memory, two API copies would each allow the full rate limit, and a restart would forget them.

**Where.** Rate limits and sign-in limits are in Redis; sessions are signed tokens and database rows.

**Example.** A user signs in through one copy and their next request is answered by another.

**Test.** [cache.test.js](../../backend/test/e2e/cache.test.js) checks that two processes share one cache entry. A full two-API setup is not tested.

**Trade-off.** Every request makes a trip to Redis or PostgreSQL.

## Load balancing

**What it is.** A program in front of several copies that shares requests between them.

**Problem.** With two APIs, something must decide who answers, and skip one that has died.

**Where.** The production setup puts [nginx](../../infrastructure/docker/balancer.conf) in front of the API. It finds the copies through Docker, so they can be added while it runs.

**Example.** One of two API copies crashes. Requests go to the other, and Docker restarts the crashed one.

**Test.** On every push, GitHub starts two copies, kills one and checks that requests are still answered.

**Trade-off.** One more thing to run, and on a single server the balancer is itself a single point of failure.

## Event-driven

**What it is.** Programs react to messages ("these calls happened") instead of calling each other and waiting.

**Problem.** Detecting incidents takes several queries and a lock. The customer's application should not wait for that.

**Where.** The API queues each batch and answers `202`. The worker processes it later.

**Example.** The database is restarting. The API still accepts events; the worker stores them when it is back.

**Test.** [full-flow.test.js](../../backend/test/e2e/full-flow.test.js) follows events from the SDK to the dashboard.

**Trade-off.** The reply cannot say what the events caused. See [decision 2](../decisions/0002-queue-event-processing.md).

## Partitioning

**What it is.** Splitting a stream or table into parts that can be handled separately.

**Problem.** Many workers need to share work without mixing up the order.

**Where.** The Kafka events topic has 6 partitions, keyed by workspace and integration. ClickHouse tables are partitioned by month.

**Example.** All payment events of one customer go to partition 4 and are processed in order.

**Test.** [kafka.test.js](../../backend/test/unit/kafka.test.js) checks the message key.

**Trade-off.** Order holds only inside a partition. See [decision 7](../decisions/0007-partition-by-integration.md).

## Hot partitions

**What it is.** One partition gets far more work than the others.

**Problem.** One huge integration keeps one worker busy while the rest wait, and others sharing that partition are delayed.

**Where.** **Not handled.** It follows from keying by integration.

**Example.** An integration sending 90% of all events limits Integris to about the speed of one partition.

**Test.** None.

**Trade-off.** A finer key, such as adding the operation, spreads load but loses order between operations.

## Consumer groups

**What it is.** Workers that share a topic: each partition is read by exactly one of them.

**Problem.** Two workers should not both process everything.

**Where.** `integris-processor`, `integris-retrier` and `integris-dead-letters`.

**Example.** With two workers, each reads 3 of the 6 partitions. If one stops, the other takes all 6.

**Test.** [kafka.test.js](../../backend/test/e2e/kafka.test.js) checks that consumers are reported. Stopping and restarting a worker was tried by hand.

**Trade-off.** A seventh worker would have nothing to read.

## Queue lag

**What it is.** How much work is waiting.

**Problem.** The API can look healthy while processing is an hour behind.

**Where.** `/v1/health/pipeline` reports the Kafka lag. The worker logs the Redis queue size every minute.

**Example.** Lag of 0 is normal. Lag that keeps growing means workers cannot keep up.

**Test.** [kafka.test.js](../../backend/test/e2e/kafka.test.js); the load tests record the peak.

**Trade-off.** It is only reported. Nothing alerts anyone yet.

## Backpressure

**What it is.** Telling senders to slow down when work arrives faster than it can be done.

**Problem.** An endless queue fills Redis until it fails and takes everything with it.

**Where.** The API answers `503` while 10,000 batches wait (Redis pipeline), `503` when no database connection becomes free, and `429` when a key passes its rate limit. The SDK keeps the events and retries.

**Example.** The worker is stopped during heavy traffic. After 10,000 batches, new ones are refused instead of accepted and lost.

**Test.** [database-busy.test.js](../../backend/test/unit/database-busy.test.js) for the database case. The queue limit has no automated test.

**Trade-off.** If the pause lasts, the SDK's buffer fills and its oldest events are dropped.

## Idempotency

**What it is.** Doing something twice has the same effect as doing it once.

**Problem.** Retries deliver the same events again.

**Where.** A unique index on workspace and event ID.

**Example.** A worker crashes after storing a batch. It is delivered again and nothing changes.

**Test.** "stores a resent event only once" in [incidents.test.js](../../backend/test/e2e/incidents.test.js), and redelivery in [kafka.test.js](../../backend/test/e2e/kafka.test.js).

**Trade-off.** See [decision 8](../decisions/0008-idempotent-processing.md).

## Retries

**What it is.** Trying again, waiting longer each time (**exponential backoff**) with some randomness (**jitter**).

**Problem.** Retrying at once hits a service that is still down. Retrying all together knocks it over again.

**Where.** The worker (8 attempts, about 1 to 2 minutes) and the SDK.

**Example.** Waits of about 1, 2, 4, 8 seconds, each shortened at random.

**Test.** [kafka.test.js](../../backend/test/unit/kafka.test.js) for the waits, [client.test.js](../../packages/sdk-node/test/client.test.js) for the SDK.

**Trade-off.** Longer retries survive longer outages but delay the moment someone finds out.

## Dead-letter queues

**What it is.** A shelf for work that keeps failing.

**Problem.** A broken batch would be retried forever, or silently lost.

**Where.** The `failed_batches` table and **Failed events** page; with Kafka, also the `integration.dlq` topic.

**Example.** An integration is deleted while its events wait. The batch is kept with the reason.

**Test.** [failed-events.test.js](../../backend/test/e2e/failed-events.test.js).

**Trade-off.** Someone has to look and press Replay. See [failure recovery](failure-recovery.md).

## Transactions

**What it is.** Several database changes that all happen, or none.

**Problem.** A crash halfway would store events without their incident.

**Where.** Storing events, updating incidents and writing outbox rows.

**Example.** Opening an incident fails: the events are not stored either, and the whole batch is retried.

**Test.** The incident tests rely on it; there is no test that breaks a transaction halfway.

**Trade-off.** A transaction holds a database connection while it runs.

## Distributed locking

**What it is.** A lock that works across several processes.

**Problem.** Two workers both see "no incident yet" and both create one.

**Where.** PostgreSQL advisory locks for an integration's incidents and for the outbox; a short Redis lock so only one request rebuilds a cache entry.

**Example.** Ten batches of failures arrive at once and produce one incident.

**Test.** "creates one incident when many batches arrive at once" in [incidents.test.js](../../backend/test/e2e/incidents.test.js).

**Trade-off.** Failures of one integration are processed one at a time. Several finer locks would allow more at once but can **deadlock** (two workers each waiting for the other's lock), which a load test showed happening.

## Transactional outbox

**What it is.** Saving "please send this message" in the same transaction as the change, and sending it afterwards.

**Problem.** The database and Kafka cannot be updated together.

**Where.** Incident messages to Kafka, and events copied to ClickHouse.

**Example.** Kafka is down when an incident opens. The message waits in the table and is sent later.

**Test.** [kafka.test.js](../../backend/test/e2e/kafka.test.js).

**Trade-off.** See [decision 11](../decisions/0011-transactional-outbox.md).

## Eventual consistency

**What it is.** Copies of data catch up after a short delay.

**Problem.** Keeping every copy exact at every moment would make everything wait for the slowest one.

**Where.** Analytics is a few seconds behind; the dashboard cache up to 15 seconds.

**Example.** A new incident shows at once. The events behind it reach the Analytics charts a few seconds later.

**Test.** [analytics.test.js](../../backend/test/e2e/analytics.test.js) waits for the copy to arrive.

**Trade-off.** Two pages can briefly show different totals.

## Cache invalidation

**What it is.** Throwing away a saved answer when the data behind it changes.

**Problem.** A fixed incident would keep showing as open.

**Where.** A version number per workspace, raised after each change.

**Example.** Resolving an incident makes the next dashboard load fresh.

**Test.** [cache.test.js](../../backend/test/e2e/cache.test.js).

**Trade-off.** See [caching](caching.md).

## Connection pooling

**What it is.** Keeping a few database connections open and sharing them.

**Problem.** Opening a connection for every request is slow, and PostgreSQL allows only so many.

**Where.** Each API and worker keeps up to `DATABASE_POOL_SIZE` connections (default 10).

**Example.** Under heavy load all connections are busy. A request waits 2 seconds, then gets `503`.

**Test.** The load tests found that this case used to answer `500`; [database-busy.test.js](../../backend/test/unit/database-busy.test.js) keeps it fixed.

**Trade-off.** All pools together must stay under PostgreSQL's limit (100 by default), so ten copies need smaller pools or a pooler such as PgBouncer in between.

## Graceful degradation

**What it is.** When one part breaks, the rest keeps working.

**Problem.** An optional extra should not take the product down.

**Where and example.**

| Broken     | Still works                               | Does not work                   |
| ---------- | ----------------------------------------- | ------------------------------- |
| ClickHouse | Accepting events, incidents, dashboard    | Analytics page                  |
| Worker     | Accepting events, reading pages           | New events wait                 |
| Kafka      | Reading pages                             | Sending events (`503`, retried) |
| Redis      | Pages already signed in, from PostgreSQL  | Sending events, signing in      |

**Test.** [cache.test.js](../../backend/test/e2e/cache.test.js) covers a missing Redis. The others were tried by hand.

**Trade-off.** Each fallback is extra code that is rarely run.

## Circuit breakers

**What it is.** After a service fails repeatedly, stop calling it for a while, like an electrical fuse. Then try once to see if it is back.

**Problem.** Waiting for timeouts from something that is down wastes time and connections.

**Where.** [Analytics queries](../../backend/src/common/circuit-breaker.ts) to ClickHouse. After 5 failures in a row, it is left alone for 30 seconds.

**Example.** While ClickHouse is down, the Analytics page says so at once instead of after 10 seconds.

**Test.** [circuit-breaker.test.js](../../backend/test/unit/circuit-breaker.test.js).

**Trade-off.** After ClickHouse returns, pages can say "unavailable" for up to 30 more seconds. Redis and Kafka do not have one: they have time limits and retries, and there is nothing useful to do without them.
