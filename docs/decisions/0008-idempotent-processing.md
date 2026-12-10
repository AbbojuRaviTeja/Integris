# 8. Deliver at least once and ignore duplicates

## Problem

If a worker crashes after storing a batch but before saying "done", the batch is delivered again. The SDK also resends when a reply gets lost. Without care, events are counted twice and false incidents open.

## Decision

Accept that delivery can repeat, and make repeating harmless. Every event has an ID, and PostgreSQL has a unique index on workspace and event ID. A stored event is skipped, and so is everything that would follow from it.

## Alternatives

- **Exactly-once delivery.** Kafka transactions can do this between Kafka topics, but not for writes to PostgreSQL.
- **Remember recent IDs in Redis.** Faster to check, but Redis and the database could disagree, and a wrong answer would lose an event.
- **Deliver at most once.** No duplicates, but a crash loses events.

## Trade-offs

- Any batch can safely be retried or replayed.
- Every insert pays for the unique index.
- An application that reuses an event ID for a different call loses the second one.
- Duplicates are recognised only while the first event is still stored.
