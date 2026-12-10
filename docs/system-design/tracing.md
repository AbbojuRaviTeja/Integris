# Tracing

## What it is

A **trace** is the story of one request: every step it caused, in order, with how long each step took. Each step is called a **span**.

Integris handles one batch of events in two separate programs. The API receives it, and the worker processes it later. Their logs are separate, so "why did this batch take eight seconds?" is hard to answer from logs. A trace joins both halves:

```text
POST /v1/events/ingest                  integris-api
├── database: check the API key
├── redis: add the batch to the queue
└── process batch                       integris-worker
    ├── database: store the events
    └── database: open or update an incident
```

## Try it

```bash
docker compose --profile tracing up -d
```

Add this to `.env`, then restart the API and the worker:

```text
OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:4318
```

Send some events, open <http://localhost:16686>, choose the service `integris-api` and press **Find traces**.

## How it works

- [OpenTelemetry](https://opentelemetry.io/) records spans for web requests, PostgreSQL queries and Redis commands without changes to the code that makes them. It is a standard, so the viewer (here [Jaeger](https://www.jaegertracing.io/)) can be swapped for another.
- The worker cannot see the API's memory. So the API writes the trace's ID into the queued batch (Redis or Kafka), and the worker continues the same trace when it picks the batch up. See [batch-trace.ts](../../backend/src/tracing/batch-trace.ts).
- Without `OTEL_EXPORTER_OTLP_ENDPOINT`, none of this is loaded.
- Health checks are left out, as are database and Redis calls that belong to no request. Otherwise the queue asking Redis for work would bury everything else.

## Trade-offs

- Every traced step costs a little time and memory, so it is off by default.
- All requests are traced. With heavy traffic you would keep only a sample, using the standard `OTEL_TRACES_SAMPLER` setting.
- Jaeger here keeps traces in memory. They disappear when it restarts.
- Only traces are collected, not metrics or logs.
