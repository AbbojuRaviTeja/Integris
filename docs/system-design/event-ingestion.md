# Event ingestion

How a report about one API call gets from a customer's application into Integris.

## The problem

The SDK and the backend each described an event in their own code. Nothing stopped them drifting apart, and there was no way to add information without risking older installations.

## The flow

```
SDK → API (check, queue, answer 202) → Redis queue → worker (normalize, detect, store) → PostgreSQL
```

The API does as little as possible: it checks the key, the data, the workspace and the rate limit, queues the events and answers. The slower work happens in the worker.

## Ideas used here

- **Synchronous and asynchronous.** Synchronous means the sender waits until the work is finished, like waiting at a counter for your food. Asynchronous means the sender gets a receipt (`202 Accepted`) and the work happens afterwards. A slow database then does not slow down the customer's application.
- **Producer and consumer.** The API produces jobs; the worker consumes them. Either can be restarted without the other.
- **Eventual consistency.** Because the work happens afterwards, an event appears on the dashboard a moment after it was accepted, not instantly.
- **At-least-once delivery.** A sender that gets no answer sends again, so the same event can arrive twice. Each event has an ID, and a repeated ID is ignored.

## One event format

[`packages/event-contracts`](../../packages/event-contracts/index.d.ts) defines two shapes:

- `IncomingEvent` is what a sender may send. Most fields are optional.
- `CanonicalEvent` is what Integris works with. Every field is present, and the tenant, provider and error category are filled in by the server.

[`normalizeEvent`](../../backend/src/events/normalize-event.ts) turns the first into the second.

## Versions

| Change                                          | What to do                                                |
| ----------------------------------------------- | --------------------------------------------------------- |
| Add an optional field                           | Keep the version. Deploy the API first, then the SDK.     |
| Remove or rename a field, or change its meaning | Add a new `schemaVersion` and keep accepting the old one. |

An event without `schemaVersion` is version 1, so SDKs released before versioning keep working. A version the API does not know is rejected with `400`.

## Alternatives and trade-offs

- **Ignoring unknown fields** would let a newer SDK talk to an older server. We reject them instead, so a response body or header cannot be sent by mistake. The cost is that the server must be upgraded first.
- **Sharing validation code, not only types,** would give the SDK a runtime dependency. The SDK has none today, so the package holds types only and the API does the validating.
