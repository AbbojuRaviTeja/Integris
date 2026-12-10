# 10. Group failures by fingerprint, one open incident each

## Problem

One outage produces thousands of failed calls. They should become one incident, also when several workers process them at the same moment.

## Decision

Give each failure a fingerprint made of integration, environment, kind of error, operation and endpoint. Take a database lock on the integration while changing its incidents, and let a unique index allow only one unresolved incident per fingerprint.

## Alternatives

- **Group by integration only.** Mixes unrelated problems.
- **Group by similarity**, merging whatever looks alike. Fewer incidents, but hard to explain, and a wrong merge hides a second problem.
- **A lock in Redis.** Could expire while the database work is still running.

## Trade-offs

- Anyone can see why two failures were grouped.
- A provider outage that affects five operations opens five incidents. They are shown as related, and severity rises.
- Failures of one integration are processed one at a time, which limits speed during a large outage. A lock per fingerprint would allow more at once, but a load test showed it deadlocking.

More: [Incident correlation](../system-design/incident-correlation.md).
