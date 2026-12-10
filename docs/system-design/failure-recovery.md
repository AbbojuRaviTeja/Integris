# Failure recovery

What happens to an event when part of Integris breaks.

## The problem

Once the API has answered `202 Accepted`, the sender forgets the event. If Integris then loses it, nobody can send it again. Before this design, a batch was given up after about 15 seconds and could only be found by looking inside Redis.

## Ideas used here

- **Idempotency.** Doing something twice has the same effect as doing it once, like pressing a lift button again. Every event has an ID that is stored only once per workspace, so any batch can safely be processed again.
- **At-least-once delivery.** A queue cannot always know whether a worker finished before it crashed, so it hands the job out again. The event may be processed twice, which is why idempotency is needed.
- **Exponential backoff.** Wait 1 second before trying again, then 2, then 4. A service that is restarting gets time to come back.
- **Jitter.** Each wait is shortened by a random amount. Without it, a thousand jobs that failed together would all retry at the same instant and knock the service over again.
- **Dead-letter queue.** A place for work that keeps failing, like a post office shelf for letters that cannot be delivered. It stops bad work being retried forever and keeps it for someone to look at.
- **Backpressure.** When work arrives faster than it can be done, tell senders to slow down.

## Retries

| Failure                                            | What happens                                          |
| -------------------------------------------------- | ----------------------------------------------------- |
| Temporary, such as the database being restarted    | Up to 8 attempts, about 1 to 2 minutes in total       |
| Permanent, such as an integration that was deleted | No retry, because it can never succeed                |
| The worker crashes while processing                | The queue notices and gives the job to a worker again |

## Failed batches

A batch with no attempts left is copied to the `failed_batches` table with its events and the reason, and only then removed from Redis. If the database is down at that moment, the job stays in Redis and the worker tries to copy it again every minute.

The **Failed events** page lists them. **Replay** queues a batch again; if it fails again it returns to the list. Only a person can start a replay, so a broken batch cannot loop. The API is `GET /v1/failed-events`, `GET /v1/failed-events/:id` and `POST /v1/failed-events/:id/replay`.

The reason shown for an unexpected error is only its type, because database error messages can contain internal details. The full error is in the worker log.

## Backpressure

While `INGEST_MAX_QUEUE_DEPTH` jobs (default 10,000) are waiting, the API answers `503` and accepts nothing new. The SDK keeps the events and tries again. The count includes jobs waiting for a retry and scheduled recovery checks. The worker logs the size of the queue every minute, and `WORKER_CONCURRENCY` limits how much it does at once.

## How long duplicates are recognised

As long as the event itself is stored. Events are kept forever unless `EVENT_RETENTION_DAYS` is set, and then old ones are deleted hourly, except those that belong to an incident. Failed batches are not deleted automatically.

## What has been tested

On a development machine, with events waiting in the queue, none were lost when the worker was stopped and started, the database was down for 20 seconds, Redis was restarted, or the worker process was killed. This does not cover Redis losing its disk. The production setup writes every change to disk (`--appendonly yes`) to narrow that risk.

## Alternatives and trade-offs

- **Leaving failed jobs in Redis** needs no table, but Redis is memory, and showing each workspace only its own jobs would mean reading all of them.
- **Replaying automatically** would recover without a person, but a batch that can never succeed would circle forever.
- **A longer retry period** would survive longer outages without anyone replaying, but delays the moment a real problem becomes visible.
