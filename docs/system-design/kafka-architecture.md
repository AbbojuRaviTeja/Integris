# Kafka

Integris can carry events from the API to the worker through Kafka instead of Redis. It is
optional and off by default.

## Kafka in simple words

Think of a shop where orders are written into a notebook. The counter writes each order on
the next line. The kitchen reads the lines in order and moves a bookmark forward. Lines
are not erased when read, so the kitchen can move the bookmark back and read them again.

| Word               | In the example                     | In Integris                                                                                    |
| ------------------ | ---------------------------------- | ---------------------------------------------------------------------------------------------- |
| **Kafka**          | The notebook system                | Stores messages in order. We run Redpanda, which speaks Kafka's language and needs less memory |
| **Broker**         | The shelf the notebook sits on     | One Redpanda server                                                                            |
| **Topic**          | One notebook                       | `integration.events` holds incoming events                                                     |
| **Partition**      | Several notebooks for one subject  | `integration.events` has 6, read side by side                                                  |
| **Offset**         | The line number                    | Position of a message in its partition                                                         |
| **Consumer**       | A cook                             | A worker process                                                                               |
| **Consumer group** | The kitchen team, sharing the work | `integris-processor`: each partition goes to one worker                                        |
| **Replication**    | Photocopies on other shelves       | Copies on other brokers. We have one broker, so none                                           |
| **Ordering**       | Lines are read top to bottom       | Guaranteed inside one partition only                                                           |
| **Lag**            | Orders not yet cooked              | Messages written but not yet processed                                                         |

## Run it

```bash
docker compose --profile kafka up -d
```

Set `EVENT_PIPELINE=kafka` in `.env`, then restart the API and the worker.
<http://localhost:3001/v1/health/pipeline> shows how many workers are reading and the lag.

## The path of an event

```text
SDK -> API -> integration.events -> worker -> detection -> PostgreSQL -> dashboard
                                      |            |
                                      |            +-> outbox -> integration.incidents
                                      |                          integration.schema.changed
                                      |                          integration.anomalies
                                      v failed
                          integration.events.failed  (wait, try again)
                                      v failed 8 times, or can never work
                               integration.dlq -> "Failed events" page
```

## What Redis still does

| Job                                       | Carried by       | Why                                       |
| ----------------------------------------- | ---------------- | ----------------------------------------- |
| Incoming events                           | Kafka (or Redis) | A stream that others may want to read too |
| "Check this incident again in 10 minutes" | BullMQ on Redis  | Kafka has no delayed jobs                 |
| Anomaly check at the end of a period      | BullMQ on Redis  | Same                                      |
| Rate limits, sign-in limits, cache        | Redis            | Fast counters and expiry                  |

## Topics

| Topic                        | Partitions | Kept    | Contains                           |
| ---------------------------- | ---------- | ------- | ---------------------------------- |
| `integration.events`         | 6          | 7 days  | Batches of events                  |
| `integration.events.failed`  | 3          | 7 days  | Batches waiting to be tried again  |
| `integration.dlq`            | 1          | 14 days | Batches given up on                |
| `integration.incidents`      | 3          | 7 days  | Incident opened, changed, resolved |
| `integration.schema.changed` | 3          | 7 days  | A response changed shape           |
| `integration.anomalies`      | 3          | 7 days  | Unusual behaviour found            |

## Partitioning

The message key is `workspace:integration`. Equal keys always go to the same partition, so
one integration's events are processed in the order they arrived.

- **Hot partition:** one very busy integration fills its partition while others idle. The
  fix would be a finer key, such as adding the operation name, at the price of ordering
  across operations.
- **Partition count** limits parallel work: with 6 partitions, a seventh worker has
  nothing to do. Partitions can be added later, but keys then move, so ordering breaks
  briefly. Six leaves room to grow.
- **Scaling:** start more workers. Kafka shares the partitions between them by itself.

## At least once, not exactly once

A worker marks a message as done only **after** processing it. If it crashes in between,
the message is read again. So nothing is skipped, but something may happen twice.

That is safe because processing is **idempotent**: every event has an ID with a unique
index in PostgreSQL, so storing it a second time does nothing.

Integris does not claim exactly-once delivery.

## Retries and the dead-letter topic

A failed batch goes to the retry topic with the time of its next attempt: about 1, 2, 4,
8 … 60 seconds, shortened at random so that many failures do not retry together. After 8
attempts it goes to the dead-letter topic. A batch that can never work (for example, its
integration was deleted) goes there at once. From there it is saved to the database and
shown on the Failed events page, where it can be replayed.

A retried batch can be processed after newer ones, so ordering is not kept for failures.

## The transactional outbox

**Problem.** Opening an incident means saving it to PostgreSQL and telling Kafka. Doing
both separately can go wrong: the database saves and the message is lost, or the message is
sent and the database change is rolled back.

**Solution.** The message is written to an `outbox_messages` table in the same transaction
as the incident, so both happen or neither does. The worker then publishes waiting
messages and deletes them. A lock makes sure only one worker publishes at a time, which
keeps the order.

**Trade-off.** Messages arrive about half a second later, and can occasionally arrive
twice. Each carries a `messageId` so a reader can notice.

## Replaying old events

Messages stay for 7 days, so they can be processed again, for example after fixing a bug.

1. Stop every worker and wait about 15 seconds.
2. Move the bookmark:

   ```bash
   docker compose exec redpanda rpk group seek integris-processor \
     --to start --topics integration.events -X brokers=127.0.0.1:19092
   ```

   `--to` also accepts a Unix time in seconds.

3. Start the worker.

Events already stored are recognised and skipped.

After a replay, a partition that has received nothing since the broker last restarted can
keep showing lag although all its messages were processed. The position is saved as soon as
a new message arrives there.

## When something breaks

Tried by hand on a development machine:

| What was broken               | What happened                                                               |
| ----------------------------- | --------------------------------------------------------------------------- |
| Worker killed, 20 events sent | The API accepted them. After a restart all were processed, about 10 s later |
| Database stopped for 15 s     | The batch was retried 4 times, then stored                                  |
| Kafka stopped                 | The API answered `503`, so the SDK keeps the events and retries             |
| Kafka started again           | Sending and processing resumed without restarting anything                  |
| All messages replayed         | No event was stored twice                                                   |

## A library problem found along the way

The client library (`@confluentinc/kafka-javascript` 1.11.1) crashes the whole process if
its `describeGroups` call is running when the broker goes away. So Integris never calls
it: each worker keeps a short-lived key in Redis to say it is reading. Its other admin
queries also stop answering after a broker restart, so each lag check opens a new
connection.

## Trade-offs compared with the Redis queue

| Kafka gives                                 | Kafka costs                                     |
| ------------------------------------------- | ----------------------------------------------- |
| Events can be replayed for 7 days           | Another server to run (about 0.5 GB of memory)  |
| Other programs can read the same events     | Retries and delays must be built by hand        |
| Order per integration                       | Parallel work is limited by the partition count |
| A large backlog sits on disk, not in memory | More moving parts to understand and watch       |

For one small installation the Redis queue is enough. Kafka earns its place when several
consumers need the same events or when replay matters.

With one broker, a lost disk loses the messages not yet processed. Production would run
three brokers with `KAFKA_REPLICATION_FACTOR=3`.

## Tests

[kafka.test.js](../../backend/test/e2e/kafka.test.js) checks duplicate delivery, the
outbox, dead-letter routing and a message that is not valid. The whole end-to-end suite
also runs through Kafka in continuous integration.
