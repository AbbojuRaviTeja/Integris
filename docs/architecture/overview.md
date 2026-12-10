# Architecture

Integris watches the third-party APIs an application depends on. The application reports each call it makes; Integris decides, with fixed rules, when those calls amount to an incident.

## Components

```mermaid
flowchart LR
    subgraph Customer
        app["Customer application<br/>with the Node.js SDK"]
        user["Browser"]
    end

    subgraph Integris
        web["Web app<br/>Next.js"]
        api["API<br/>NestJS"]
        worker["Worker<br/>BullMQ"]
        redis[("Redis<br/>queue and rate limits")]
        db[("PostgreSQL<br/>row-level security")]
    end

    user -->|"pages, session cookie"| web
    web -->|"REST, access token"| api
    app -->|"events, API key"| api
    api -->|"queue events"| redis
    redis -->|"jobs"| worker
    api --> db
    worker -->|"store events, update incidents"| db
```

| Component | Code | Responsibility |
|---|---|---|
| Web app | `frontend/` | Pages, and a server-side proxy that keeps tokens in HttpOnly cookies |
| API | `backend/src/` | Authentication, workspace management, accepting events |
| Worker | `backend/src/worker/` | Processing queued events, opening and resolving incidents |
| SDK | `packages/sdk-node/` | Recording calls in the customer's application and sending them in batches |

The API and the worker share one codebase and run as separate processes.

Two parts are optional and not shown in the diagram:

- **Kafka** can carry events from the API to the worker instead of the Redis queue. See [Kafka](../system-design/kafka-architecture.md).
- **ClickHouse** keeps a copy of events for the Analytics page. See [analytics](../system-design/clickhouse-design.md).

## How an event becomes an incident

```mermaid
sequenceDiagram
    participant App as Customer app
    participant API
    participant Redis
    participant Worker
    participant DB as PostgreSQL

    App->>API: POST /v1/events/ingest (up to 100 events)
    API->>DB: Check the API key and integration IDs
    API->>Redis: Count against the key's rate limit
    API->>Redis: Add the batch to the queue
    API-->>App: 202 Accepted
    Redis->>Worker: Deliver the job
    Worker->>DB: Store events, skipping duplicates
    Worker->>DB: Lock the failure group
    alt Threshold reached
        Worker->>DB: Open an incident and attach the failures
    end
    Worker->>Redis: Schedule a recovery check
```

If processing fails, the job is tried up to eight times over about two minutes. Retrying is safe because an event ID is stored only once per organization. A batch that still fails is saved so it can be inspected and replayed; see [failure recovery](../system-design/failure-recovery.md).

## Detection rules

Failures are grouped by integration, environment, kind of failure, operation and endpoint.

| Kind of failure | Failures within 5 minutes to open an incident |
|---|---|
| Timeout, server error (5xx), connection, DNS, TLS | 3 |
| Authentication (401), permission (403), rate limit (429), slow response (3 s or more), other | 5 |

An incident resolves by itself after 10 minutes without a new failure, once three calls to the same endpoint have succeeded (see [incident correlation](../system-design/incident-correlation.md)). The rules are in [failure-rules.ts](../../backend/src/events/failure-rules.ts).

## Security

| Concern | Approach |
|---|---|
| One organization reading another's data | Role checks in the API, and PostgreSQL row-level security underneath |
| Passwords | Hashed with scrypt |
| Sessions | 15-minute access tokens; single-use refresh tokens for up to 7 days |
| Password guessing | 5 wrong passwords for an email from one address, or 20 from all addresses, pause sign-in for 15 minutes |
| Stolen password | Optional two-step verification with an authenticator app, plus one-time recovery codes. The secret is stored encrypted |
| API keys | Only a hash is stored; keys have scopes and can be rotated or revoked |
| Sensitive data in telemetry | The SDK never sends request bodies or headers, and strips query strings and IDs from URLs |

## Further reading

- [Database diagram](database.md)
- [Scalability and system design](../system-design/scalability.md)
- [Decision records](../decisions/README.md)
