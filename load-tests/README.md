# Load tests

These send many events at once to find out how much Integris can handle, using [k6](https://k6.io/). Results are in [performance benchmarks](../docs/system-design/performance-benchmarks.md).

## Run one

You need Docker, with PostgreSQL and Redis running and no API already on port 3001.

```bash
docker compose up -d postgres redis
corepack pnpm --filter @integris/backend build
node load-tests/run.mjs baseline
```

The runner starts its own API and worker, creates a temporary workspace, runs k6, waits until the worker has caught up, prints a report and deletes the test events. The per-key rate limit is raised for the run.

| Profile    | What it does                          | Question it answers                     |
| ---------- | ------------------------------------- | --------------------------------------- |
| `baseline` | 1 sender for 30 seconds               | How fast is it when nothing competes?   |
| `load`     | 20 senders for 1 minute               | How does it cope with steady traffic?   |
| `stress`   | grows to 200 senders over 80 seconds  | Where does it stop keeping up?          |
| `spike`    | 5 senders, suddenly 150, then 5 again | Does it recover after a rush?           |
| `soak`     | 5 senders for 5 minutes               | Does memory keep growing over time?     |

Each sender sends 10 events, waits a tenth of a second, and repeats.

Options:

- `--kafka` uses the Kafka pipeline (first run `docker compose --profile kafka up -d`).
- `--workers=3` runs that many workers.
- `--failures=50` makes that percentage of events fail, so incident detection has work to do.

Set `LOAD_LOG_DIR` to a folder to keep what the API and worker printed.

## Query speed

```bash
docker compose --profile analytics up -d
node load-tests/queries.mjs 100000
```

This fills a temporary workspace with that many made-up events, times the dashboard and the analytics pages, and deletes the events again.

## Reading the report

| Field                          | Meaning                                                                   |
| ------------------------------ | ------------------------------------------------------------------------- |
| `latencyMs.p95`                | 95 of every 100 requests were answered at least this fast                 |
| `errorPercent`                 | requests that were not accepted; `failuresByStatus` says why              |
| `eventsAcceptedPerSecond`      | how fast the API took events in                                           |
| `workerEventsPerSecond`        | how fast events were stored, from the first request until the last one    |
| `peakBacklogBatches`           | most batches waiting for the worker at once (the queue lag)               |
| `secondsToCatchUpAfterSending` | how long the worker needed after the senders stopped                      |
| `apiCpuCores`                  | average processor cores used; `1` means one core busy the whole time      |
