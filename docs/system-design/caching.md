# Caching with Redis

## The idea in one example

Five people keep the dashboard open. Each load counts every event of the last 24 hours.
Without a cache, PostgreSQL does that same counting five times and gets the same answer.
With a cache, the first load does the counting and keeps the answer in Redis for 15
seconds. The other four read it from Redis.

The price: the numbers can be up to 15 seconds old.

## What is cached

| Data                          | Why                                        | Kept for | Dropped early when                                        |
| ----------------------------- | ------------------------------------------ | -------- | --------------------------------------------------------- |
| Dashboard summary             | Expensive to compute, read often           | 15 s     | An incident opens or changes, or an integration is edited |
| A workspace's integration IDs | Checked on every request that sends events | 60 s     | An integration is added, edited or removed                |

`DASHBOARD_CACHE_SECONDS` changes the first time. `0` turns that cache off.

## What is deliberately not cached

- **API keys and sessions.** A revoked key must stop working at once, and a cache would
  let it work a little longer.
- **Event bodies and anything secret.** The cache holds counts, names and IDs.
- **Duplicate event IDs.** PostgreSQL already rejects duplicates with a unique index. A
  second check in Redis could disagree with it, and a wrong answer there would lose an
  event.
- **Incident grouping state.** It lives in PostgreSQL, where it is protected by locks. See
  [incident correlation](incident-correlation.md).

## Cache-aside

The application looks in Redis. If the answer is there (a **hit**), it is returned. If not
(a **miss**), the application reads PostgreSQL, saves the answer in Redis with an expiry
time, and returns it. PostgreSQL stays the source of truth.

## TTL (time to live)

Every entry expires on its own. Up to 10% is added at random, so entries created together
do not all expire together.

## Invalidation

When data changes, its cached copies must go. Each workspace has a version number for
each kind of data, and the number is part of the key:

```text
integris:cache:<workspace>:dashboard:7:PRODUCTION:24h
                                     ^ version
```

Invalidating means adding 1. Old entries are never read again and expire by themselves.

This also closes a race. A slow request reads old data, the data changes, and then the
slow request saves its old answer. It saves it under version 7, but everybody now reads
version 8.

Invalidation happens after the database change is committed. Doing it earlier would let
another request cache the old data again.

## Cache stampede

When a popular entry expires, many requests miss at the same moment and all hit the
database. To prevent this, one request takes a short lock in Redis and rebuilds the entry.
The others wait up to 2 seconds for it. If it never appears, they read the database
themselves, so a crashed request cannot block anyone for good.

## When Redis is down

| Part           | What happens                                                            |
| -------------- | ----------------------------------------------------------------------- |
| Cache          | Skipped. Pages still work and read PostgreSQL.                          |
| Sending events | Refused with `503`. The SDK retries. The queue needs Redis.             |
| Sign-in        | Refused with `503`. Without Redis, password guessing cannot be limited. |

If invalidation fails during a short Redis problem, a cached entry stays until it expires:
at most about a minute.

## Rate limit counters

Each API key may send a set number of events per minute
(`INGEST_RATE_LIMIT_PER_MINUTE`). The counter is in Redis, not in the API's memory, so the
limit holds when several API processes run side by side.

## Memory

The same Redis holds the event queue, which must never be thrown away to make room. So the
production setup limits Redis memory (`REDIS_MAXMEMORY`, default 256 MB) and uses the
`noeviction` policy: when it is full, new writes fail and senders are told to retry.
Every cache entry has an expiry time, so the cache cannot grow without end.

A larger installation would run a second Redis for the cache, with a policy that removes
the least used entries.

## Trade-offs

| Choice                            | Gain                          | Cost                                     |
| --------------------------------- | ----------------------------- | ---------------------------------------- |
| Cache the dashboard for 15 s      | Far fewer heavy queries       | Numbers can be slightly old              |
| Version numbers instead of delete | No race with slow requests    | Old entries use memory until they expire |
| One Redis for queue and cache     | One thing to run              | The cache shares memory with the queue   |
| Go to the database if Redis fails | A cache problem is not outage | The database suddenly gets all the reads |

## Tests

[cache.test.js](../../backend/test/e2e/cache.test.js) checks hits, expiry, invalidation,
the slow-request race, one rebuild for twenty simultaneous requests across two processes,
separation between workspaces, and that everything still works without Redis.
