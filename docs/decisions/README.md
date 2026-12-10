# Decision records

Short notes on the choices that shape Integris: what was decided, why, and what it costs.

1. [Enforce tenant isolation in the database](0001-row-level-security.md)
2. [Process events through a queue](0002-queue-event-processing.md)
3. [Detect failures with fixed rules](0003-rule-based-detection.md)
4. [Keep session tokens in HttpOnly cookies](0004-session-tokens.md)
5. [Limit password guessing per email and address](0005-sign-in-limit.md)
6. [Offer Kafka as a second way to carry events](0006-kafka.md)
7. [Partition events by workspace and integration](0007-partition-by-integration.md)
8. [Deliver at least once and ignore duplicates](0008-idempotent-processing.md)
9. [Copy events to ClickHouse for analytics](0009-clickhouse.md)
10. [Group failures by fingerprint, one open incident each](0010-incident-correlation.md)
11. [Publish messages through an outbox table](0011-transactional-outbox.md)
