# 7. Partition events by workspace and integration

## Problem

Kafka keeps order only inside a partition. Detection works better when one integration's calls arrive in order, but putting everything in one partition would allow only one worker.

## Decision

The message key is `workspace:integration`. The events topic has 6 partitions.

## Alternatives

- **No key.** Spreads load evenly, but loses order.
- **Key by workspace.** One large customer would fill one partition.
- **Key by operation.** Spreads better, but failures of one integration would be processed out of order.

## Trade-offs

- One integration's events are processed in the order they arrived, except those that had to be retried.
- A very busy integration can overload its partition while others are idle (a hot partition).
- At most 6 workers can share the events topic. Adding partitions later moves keys and breaks order briefly.
