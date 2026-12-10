# 2. Process events through a queue

## Context

Detecting incidents takes several database queries and a lock. Doing this while the customer's application waits would make reporting slow, and a database problem would lose events.

## Decision

The API validates a batch, adds it to a Redis queue (BullMQ) and replies `202 Accepted`. A separate worker process does the rest.

## Consequences

- Reporting stays fast during traffic spikes.
- Failed jobs are retried; storing events is idempotent, so retries are safe.
- Results appear a moment after the request, not in the response.
- Redis and a second process have to be running.
