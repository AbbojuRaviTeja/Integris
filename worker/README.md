# Worker

Processes telemetry events from the Redis queue: stores them, detects failures and updates incidents.

The code lives in [`backend/src/worker`](../backend/src/worker) so that the API and the worker share one database client and detection logic. It runs as its own process.

```sh
docker compose up -d postgres redis
pnpm --filter @integris/worker dev
```

In production, build the backend and run `pnpm --filter @integris/worker start`.

Failed jobs are tried up to 8 times with exponential backoff and jitter. Processing is idempotent, so a retried batch does not create duplicate events. A batch that still fails is kept under **Failed events** in the dashboard; see [failure recovery](../docs/system-design/failure-recovery.md).

`WORKER_CONCURRENCY` sets how many batches one worker processes at the same time (default 5).
