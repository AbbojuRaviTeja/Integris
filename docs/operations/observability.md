# Observability

Three kinds of signal, each tied together by a **request id**.

## Request ids

Every request gets an id (or keeps a valid `x-request-id` that the caller sent: 8 to 64 letters,
digits, `.`, `_`, `-`; anything else is replaced). It is returned in the `x-request-id` response
header and is on every log line written while handling the request. A person reporting a problem
can quote it.

## Logs

* In containers, logs are JSON lines (`LOG_FORMAT=json`): time, level, service, context, requestId, message.
* Every line is passed through a redaction step first (`backend/src/observability/logger.ts`):
  bearer tokens, API keys, JWTs, `password=`/`token=`/`secret=` values, passwords in connection URLs,
  Slack webhook addresses and webhook signing secrets are replaced with `[redacted]`.
  Tested in `backend/test/unit/redact.test.js`. This is a safety net; the first rule is still never
  to log a secret.
* In AWS they go to CloudWatch Logs groups `/integris/<environment>/{api,web,worker,migrate}`, kept 30 days.
* Audit records (who did what in a workspace) are stored in the database, not in logs.

## Metrics

Each process serves Prometheus metrics on a **separate port** that the load balancer does not forward:
API 9464, worker 9465 (`/metrics` only). Locally they bind to 127.0.0.1. In AWS the load balancer has no rule for these ports, and no security group rule allows anyone to reach
them yet: a metrics collector inside the private network (managed Prometheus or the CloudWatch agent) still
has to be chosen and given access (see the readiness review).
Names are listed in `backend/src/observability/metrics.ts`. Labels are fixed and few (route pattern,
method, status): never ids or emails, so the number of series stays bounded.

Run the local stack: `docker compose --profile monitoring up -d`, Prometheus on http://localhost:9090,
Grafana on http://localhost:3002 (user `admin`, password from `GRAFANA_PASSWORD`, default
`integris-local`, **local only**). Both ports are bound to this machine only.

## Traces

OpenTelemetry traces already exist (Part 2): set `OTEL_EXPORTER_OTLP_ENDPOINT`; locally
`docker compose --profile tracing up -d` and open http://localhost:16686. A trace follows an event from
the API request through the queue to the worker.

## Health checks

| Address | Question | Used by |
| --- | --- | --- |
| `GET /v1/health` | Is the process alive? | Container health check (restart if it fails) |
| `GET /v1/health/ready` | Can it serve right now? PostgreSQL and Redis are required (503 if either is down). ClickHouse and the worker are reported but do not fail it | Load balancer target health |
| `GET /v1/health/pipeline` | With Kafka: broker reachable, consumers alive, lag | Operators |

Verified by `backend/test/failure/dependency-outage.test.js`, which stops PostgreSQL and Redis in turn
and checks the readiness answer, that the process stays alive, that requests fail fast, and that the
system recovers by itself. Run it with `pnpm --filter @integris/backend test:failure` (needs Docker and a
running API and worker; it briefly stops the local containers).

## Graceful shutdown

Both processes call `enableShutdownHooks`: on SIGTERM the API stops accepting new connections and
finishes current requests; the worker closes its queue consumers, which waits for the jobs in progress.
ECS gives the API 30 s and the worker 60 s (`stopTimeout`) before killing them. A job cut off anyway is
retried by the queue (processing is idempotent, ADR 0008).
