# 6. Offer Kafka as a second way to carry events

## Problem

The Redis queue hands each batch to one worker and then forgets it. After fixing a bug we cannot process last week's events again, and another program cannot read the same stream.

## Decision

Events can travel through Kafka (we run Redpanda) by setting `EVENT_PIPELINE=kafka`. Redis stays the default and still does delayed jobs, rate limits and caching.

## Alternatives

- **Only Redis.** Simplest, but no replay and one reader.
- **Only Kafka.** One path to maintain, but everyone would have to run a broker, and delayed jobs would still need Redis.
- **Apache Kafka itself.** Needs more memory than Redpanda on a development laptop. The code speaks the Kafka protocol, so either works.
- **RabbitMQ.** A good work queue, but built to delete messages once read.

## Trade-offs

- Events are kept for 7 days and can be replayed.
- Two pipelines have to be tested; continuous integration runs the API tests through both.
- Retries and the dead-letter topic had to be written by hand.
- The client library has a crash bug that the code works around.

More: [Kafka](../system-design/kafka-architecture.md).
