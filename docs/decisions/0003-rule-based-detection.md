# 3. Detect failures with fixed rules

## Context

A single failed call is often a blip. Opening an incident for each one trains people to ignore them. Anomaly detection could adapt to each integration, but it needs history and is hard to explain.

## Decision

Classify each event by status code, error type and latency. Open an incident when a kind of failure reaches a fixed threshold within five minutes. Resolve it after ten quiet minutes, once three calls to that endpoint have succeeded.

## Consequences

- Anyone can tell why an incident opened.
- The rules can be tested without a database.
- Thresholds are the same for every integration; a very busy or very quiet one may need its own later.
- Silence alone never resolves an incident, because it may mean the application stopped calling.
