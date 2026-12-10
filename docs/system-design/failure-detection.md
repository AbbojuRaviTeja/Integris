# Failure detection

Deciding which calls, or groups of calls, are a problem.

## The problem

"Slow" is 500 ms for a lookup and a minute for an export. A `404` is an error for one API and the normal way to say "no such customer" for another. One fixed rule is wrong for most people.

## Ideas used here

- **Rolling window.** Looking only at the last few minutes, so the answer follows what is happening now.
- **Error rate.** The share of calls that fail. Two failures matter in ten calls, not in ten thousand.
- **Percentile.** The p95 response time is the time that 95 of every 100 calls beat. An average hides the slow ones; p95 shows them.
- **Minimum sample.** With three calls, one failure is already 33%. Rates are judged only once there are enough calls.

## Two kinds of rule

**Single calls.** Each call is classified (authentication, permission, rate limit, timeout, DNS, TLS, connection, server error, slow, unexpected status). An incident opens when enough of one kind happen on one endpoint within the window: 3 or 5 by default.

**Many calls together.** Off until you set a limit:

- _Error rate_: at least this percentage of calls failed. Critical from 50%, otherwise high.
- _Latency_: p95 or p99 is over this time. Medium severity.

A short window catches sudden bursts; a long one catches steady trouble.

## Settings

Set them under **Alert limits** on an integration's page, or with `PUT /v1/integrations/:id/detection`:

```json
{
  "slowCallMs": 1500,
  "ignoredStatusCodes": [404],
  "windowMinutes": 5,
  "failuresToOpen": 3,
  "errorRate": { "percent": 10, "windowMinutes": 5, "minCalls": 20 },
  "latency": { "percentile": 95, "thresholdMs": 2000, "windowMinutes": 15, "minCalls": 20 },
  "schemaLearningSamples": 5,
  "schemaConfirmationSamples": 3,
  "operations": [{ "operation": "export", "slowCallMs": 60000 }]
}
```

Anything left out uses the default. Entries in `operations` can change `slowCallMs`, `ignoredStatusCodes`, `errorRate` and `latency`; they are set through the API only.

## Limits

- Response checks are limited to [schema changes](schema-detection.md). Content type and empty bodies are not reported by the SDK.
- Limits are numbers you choose. Comparing against what is normal for you is [anomaly detection](anomaly-detection.md).

## Alternatives and trade-offs

- **Rate rules on by default** would catch more, but any default is wrong for someone and noisy alerts get ignored.
- **A rules language** would be more flexible and much harder to use and to test.
- Percentiles are computed from stored events each time a batch arrives. That is simple and exact, and gets slower as traffic grows.
