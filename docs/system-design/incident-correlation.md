# Incident correlation

Turning thousands of failed calls into one thing a person can act on.

## The problem

When a provider goes down, ten thousand calls fail. Ten thousand alerts help nobody; one incident that says "payments have been failing since 10:02, 10,000 times" does.

## Ideas used here

- **Fingerprint.** A short value made from what makes two failures "the same": integration, environment, kind of error, operation and endpoint. Failures with the same fingerprint belong together. Workspaces never share one.
- **Race condition.** Two workers both see "no incident yet" and both create one.
- **Lock.** Makes the second worker wait until the first has finished, so it sees the incident already there.
- **Unique constraint.** A rule in the database itself, so a duplicate is refused even if the code has a mistake.

## Stages

```
Detected ──► Investigating ◄──► Identified ──► Resolved
                                                  │
              Reopened ◄──────────────────────────┘
```

Any unresolved incident can be resolved. A reopened one continues like a new one.

- **Resolves itself** after 10 minutes without failures **and** 3 successful calls to that endpoint (`recoverySuccesses`). One success can be luck.
- **Reopens** if the same problem returns within an hour of being resolved, so a flapping service gives one incident with its history instead of many.

Schema changes do not resolve themselves, and anomalies resolve when behaviour is normal again.

## Severity

Starts from the kind of problem, then goes up one level for each of:

- the integration is marked critical (down one if marked low);
- 100 or more events, or an hour or longer;
- three or more operations failing in the same way, which suggests the whole provider is affected.

It never goes down by itself.

## What an incident shows

First and last failure, total events, results by status or error, affected operations, every stage change and who made it, other incidents on the same integration within ten minutes (including schema changes), and progress towards resolving itself.

## Never two for one problem

1. Each change takes a PostgreSQL advisory lock on the integration, inside the same transaction.
2. A unique index allows only one unresolved incident per fingerprint.
3. Each event is stored once, and attached to an incident once, so a retried batch changes nothing.

A test sends ten batches at the same moment and expects exactly one incident.

**Why one lock per integration.** There used to be one per fingerprint. A load test with many failures showed the problem: one batch held the lock for A and waited for B, while another held B and waited for A. This is a **deadlock**. PostgreSQL ends it by cancelling one of them, and during an outage this happened so often that the worker almost stopped. With one lock, there is nothing to wait for in a circle.

## Alternatives and trade-offs

- **Merging related incidents automatically** would give fewer of them, but a wrong merge hides a second problem. Integris lists them side by side and lets a person decide.
- **Grouping by integration only** is simpler and mixes unrelated problems.
- **Locks without the unique index** work until some new code forgets the lock.
