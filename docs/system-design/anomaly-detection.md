# Anomaly detection

Noticing that an endpoint is behaving differently from usual, without anyone choosing a limit.

## The problem

A 5% error rate is a disaster for a payment API that normally has none, and an ordinary day for a flaky one. No single number fits both.

## Ideas used here

- **Baseline.** What is normal for this endpoint, worked out from its recent past.
- **Moving average.** The average of recent periods. The exponentially weighted kind (EWMA) counts newer periods for more, so it follows gradual change.
- **Standard deviation.** How much a number usually wobbles. A bus that is usually within 1 minute of time being 10 minutes late is surprising; one that varies by 15 minutes is not.
- **z-score.** How many standard deviations away from normal a value is.
- **False positive.** An alert when nothing is wrong.

No machine learning is involved: this is arithmetic on the last periods.

## How it works

Time is cut into periods (5 minutes by default). A few seconds after each one ends, every endpoint's period is compared with up to 48 earlier ones.

| Measured               | Flagged when it is unusual and…  | Severity                                |
| ---------------------- | -------------------------------- | --------------------------------------- |
| Share of calls failing | at least 10 points higher        | Critical from 50%, otherwise by z-score |
| p95 response time      | at least 1.5 times higher        | By z-score                              |
| Number of calls        | at least double, or half or less | Spike: low. Drop: by z-score            |

"Unusual" means a z-score of at least the sensitivity (3 by default). By z-score, severity is high at twice the sensitivity and medium below that.

The incident resolves itself when a later period is normal again.

## Keeping it quiet

- Both tests must pass: statistically unusual **and** big enough to matter.
- An endpoint needs 12 earlier periods before it is judged.
- A period with fewer than 10 calls is not judged for errors or speed.
- A history that never varied is still allowed a little wobble.
- Fewer errors and faster answers are never reported.

## Turning it on

Tick the box under **Alert limits**, or set it through the [detection settings](failure-detection.md):

```json
{ "anomaly": { "periodMinutes": 5, "sensitivity": 3, "minPeriods": 12, "minCalls": 10 } }
```

## Limits

- A z-score assumes values scatter evenly around an average. Response times and error rates often do not (a few are far higher than the rest), so treat the score as a rough guide.
- There is no idea of time of day or week. Traffic that is always quiet at night will be reported as a drop.
- An outage that lasts long enough becomes part of the baseline and starts to look normal. The rules with fixed limits still apply.
- Traffic stopping is noticed for a few periods after it stops, not indefinitely.

## Alternatives and trade-offs

- **Median-based measures** resist outliers better and are harder to explain.
- **Seasonal models** would handle daily patterns, and need weeks of history.
- **Machine learning** could find subtler patterns, but could not say plainly why it raised an alert.
