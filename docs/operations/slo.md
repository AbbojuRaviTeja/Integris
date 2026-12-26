# Service level objectives

An **SLI** is something we measure. An **SLO** is the target for it. The **error budget** is how much
failure the target allows. These are **starting targets chosen before launch, not promises to
customers**. They should be revisited with real traffic after the first months.

All numbers come from the metrics in `backend/src/observability/metrics.ts`, collected by Prometheus
(`infrastructure/monitoring/`). Nothing below has been measured against real production traffic yet,
because there is none.

| # | What the customer experiences | SLI (what is measured) | SLO target | Window |
| - | --- | --- | --- | --- |
| 1 | "My events are accepted" | Share of requests to `/v1/events/ingest` that did **not** end in a 5xx. 4xx (bad key, bad data) and 429 (rate or plan limit) are the sender's doing and do not count against us | 99.9% | 30 days |
| 2 | "The dashboard is quick" | 95th percentile response time of `/v1/dashboard*` | under 500 ms | 5 minute windows, alert after 15 minutes |
| 3 | "I hear about a problem soon" | 95th percentile of the time from a batch being accepted to its events being stored and checked for incidents (`integris_event_processing_delay_seconds`) | under 30 s | 5 minute windows |
| 4 | "My events are not lost" | Share of event batches the worker stores, out of those it finishes or gives up on (`integris_event_batches_processed_total`) | 99.9% | 30 days |

## Error budgets

For a 99.9% target over 30 days the budget is 0.1%: about **43 minutes** of total failure, or the
same share of failed requests spread over the month.

How the budget is spent, and what to do:

| Budget used | Meaning | Action |
| --- | --- | --- |
| Less than 50% | Healthy | Normal work |
| 50% to 100% | Careful | Prefer reliability work over new features; extra review on risky changes |
| Over 100% | Target missed | Pause feature releases until the cause is fixed; write a short review of what happened |

## Alerts

Defined in `infrastructure/monitoring/alerts.yml` (checked with `promtool`). Two speeds for SLO 1:

* **Fast burn, page:** more than 14.4 times the allowed failure rate over both 5 minutes and 1 hour.
  At that speed the whole month's budget would be gone in about two days.
* **Slow burn, ticket:** more than 6 times the allowed rate over 6 hours.

Other alerts: processing failures above 0.1% for 15 minutes, dashboard slow, event delay above 30 s,
API or worker not scraped, queue backlog, failed batches waiting, notifications all failing.

## Reporting

Open Grafana (`docker compose --profile monitoring up -d`, then http://localhost:3002), dashboard
"Integris overview". The recorded series `integris:ingest_error_ratio:rate*`,
`integris:processing_failure_ratio:rate1h`, `integris:dashboard_p95_seconds:rate5m` and
`integris:event_delay_p95_seconds:rate5m` are the SLIs. A monthly report is these numbers over 30 days:

```
1 - (sum(increase(integris_http_requests_total{route="/v1/events/ingest",status=~"5.."}[30d]))
     / sum(increase(integris_http_requests_total{route="/v1/events/ingest"}[30d])))
```

## Known gaps

* The event delay is measured only on the Redis queue path (the path used first in production). With
  Kafka there is no equivalent yet.
* Metrics are per process and reset on restart; Prometheus handles this for rates.
* The SLIs measure from the server's side. A customer who cannot reach the load balancer at all is
  invisible to them. An outside check (a "synthetic probe") is not built.
* No long-term metrics storage: the local Prometheus keeps 7 days. In AWS, a managed Prometheus or
  retention plan is still to be chosen (see the readiness review).
