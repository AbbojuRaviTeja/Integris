# 11. Publish messages through an outbox table

## Problem

Opening an incident means saving it in PostgreSQL and announcing it in Kafka. These are two systems. If one write succeeds and the other fails, they disagree for good.

## Decision

Write the message into an outbox table in the same transaction as the change. The worker sends waiting messages and deletes them afterwards. The same pattern copies events to ClickHouse.

## Alternatives

- **Send right after saving.** A crash in between loses the message.
- **Send before saving.** A rolled-back change is still announced.
- **Read the database's change log** (change data capture, for example Debezium). No polling, but another system to run.

## Trade-offs

- A message is never lost and never sent for a change that did not happen.
- It can be sent twice, so each carries an ID.
- It arrives a little late: about half a second for Kafka, a few seconds for analytics.
- While Kafka or ClickHouse is down, the table grows.
