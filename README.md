# Integris

Integris is an API integration failure intelligence platform that monitors third-party API integrations and provides deterministic failure detection.

## Live deployment

**Try it: [integris-eight.vercel.app](https://integris-eight.vercel.app)** (sign up with any email).

| Part                    | Runs on            | Address                                                                                                                                                                              |
| ----------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Web app (Next.js)       | Vercel             | https://integris-eight.vercel.app                                                                                                                                                    |
| API (NestJS)            | Railway, Singapore | https://integris-api-production.up.railway.app ([health](https://integris-api-production.up.railway.app/v1/health), [API docs](https://integris-api-production.up.railway.app/docs)) |
| Worker (BullMQ)         | Railway, Singapore | private                                                                                                                                                                              |
| PostgreSQL 18 and Redis | Railway, Singapore | private network only                                                                                                                                                                 |

Every push to `main` deploys automatically: Vercel rebuilds the web app, and Railway rebuilds the API and the worker from `backend/Dockerfile`. Before the new API starts, database migrations are applied; the worker waits for them. A release that fails its health check never replaces the running one.

Not switched on yet: email (verification and password-reset messages need `SMTP_URL`), billing (Stripe keys) and the optional Kafka and ClickHouse parts. Details, settings and how to set it up again: [Railway and Vercel deployment](docs/deployment/railway-vercel.md).

## Documentation

- [Architecture](docs/architecture/overview.md): components, event flow, detection rules and security
- [Database diagram](docs/architecture/database.md)
- [Decision records](docs/decisions/README.md)
- [Railway and Vercel deployment](docs/deployment/railway-vercel.md): how the live version is set up
- [Deployment](docs/deployment.md): run it on a server with Docker
- [AWS deployment](docs/deployment/aws.md): the Terraform setup for a larger production launch
- [Event ingestion](docs/system-design/event-ingestion.md): the event format and how it is versioned
- [Failure detection](docs/system-design/failure-detection.md): the rules and how to set your own limits
- [Incident correlation](docs/system-design/incident-correlation.md): how failures become one incident, and its stages
- [Anomaly detection](docs/system-design/anomaly-detection.md): noticing what is unusual for you
- [Schema detection](docs/system-design/schema-detection.md): how changed API responses are noticed
- [Kafka](docs/system-design/kafka-architecture.md): the optional Kafka pipeline, explained from the start
- [Analytics](docs/system-design/clickhouse-design.md): why ClickHouse, and how events get there
- [Caching](docs/system-design/caching.md): what is kept in Redis, and what happens without it
- [Scalability](docs/system-design/scalability.md): each system design idea, where it is used, and what is not built
- [Failure recovery](docs/system-design/failure-recovery.md): retries, failed events and what happens under load
- [Tracing](docs/system-design/tracing.md): follow one request from the API to the worker
- [Performance](docs/system-design/performance-benchmarks.md): measured speed and limits, and how to measure them yourself
- API reference: Swagger UI at `/docs` on the running API
- [Node.js SDK](packages/sdk-node/README.md)
- [Failure simulator](apps/integration-simulator/README.md): try Integris against failures on demand

## Repository Structure

- `frontend`: Next.js customer dashboard.
- `backend`: NestJS modular monolith.
- `worker`: Background BullMQ job processor.
- `packages/sdk-node`: Customer Node.js telemetry SDK.
- `packages/event-contracts`: The event format shared by the SDK and the backend.
- `apps/integration-simulator`: A fake provider that fails on command.
- `infrastructure/docker`: Container configuration.
- `docs`: Architecture and technical documentation.

## Frontend Status

The Next.js frontend includes public pages, backend-backed registration/sign-in, and API-backed workflows for integrations/endpoints, incidents, organization settings, members/invitations, API keys, profile, and schema history. The sidebar has Overview, Integrations, Incidents, Analytics and Settings; API keys, failed events, response changes and the profile are under Settings. Dashboard metrics and integration health come from ingested events. An integration shows **Degraded** when at least 5% of its calls in the last 24 hours failed and **Failing** at 50% (judged only from 10 calls up), or when an unresolved incident says so; one that has sent nothing yet shows **No data**.

Provider polling is not performed. Applications send telemetry to `POST /v1/events/ingest` using an API key with the `events:write` scope, either directly or with the [Node.js SDK](packages/sdk-node/README.md). The API queues events in Redis and the [worker](worker/README.md) processes them, deduplicating organization event IDs and deterministically grouping failures into incidents. Each API key is limited to `INGEST_RATE_LIMIT_PER_MINUTE` events (default 6000).

An incident opens when failures of one kind on one endpoint reach a threshold within five minutes: 3 for timeouts, server errors, connection, DNS and TLS errors, and 5 for everything else, including authentication and permission errors. It resolves by itself after ten minutes without failures, once three calls to that endpoint have succeeded. These are the defaults; each integration can [set its own](docs/system-design/failure-detection.md). The rules are in [failure-rules.ts](backend/src/events/failure-rules.ts).

Five wrong passwords for one email from one address within 15 minutes pause sign-in for 15 minutes (20 across all addresses). This needs Redis. Users can turn on two-step verification (an authenticator app code at sign-in, with recovery codes) from their profile. Invitation links are emailed when `SMTP_URL` is set (see `.env.example`); without it, copy the link from the workspace settings. Authentication credentials are sent to the backend; the frontend keeps the access and refresh tokens only in HttpOnly cookies and renews an expired session automatically.

Run the frontend locally:

```powershell
pnpm --filter @integris/frontend dev
```

Validate the frontend:

```powershell
pnpm --filter @integris/frontend typecheck
pnpm --filter @integris/frontend lint
pnpm --filter @integris/frontend build
```

Run the browser tests with the database, Redis, the API and the worker running:

```powershell
pnpm --filter @integris/frontend exec playwright install chromium
pnpm --filter @integris/frontend test:e2e
```

## Backend Status

The NestJS API exposes authentication (`/v1/auth`), an organization-scoped dashboard (`/v1/dashboard/summary`), integration/endpoint CRUD (`/v1/integrations`) with a provider registry (`/v1/integrations/providers`), incidents and status history (`/v1/incidents`), organization/profile/member/invitation management, API-key issuance/rotation/revocation (`/v1/api-keys`), versioned schema history (`/v1/schema-history`), and scoped, rate-limited event ingestion (`POST /v1/events/ingest`). Health/readiness and Swagger UI are available at `/v1/health`, `/v1/health/ready`, and `/docs`. Passwords are hashed with scrypt; access tokens are signed with `JWT_ACCESS_SECRET`, expire after 15 minutes, and are validated against current organization membership on each protected request. Single-use refresh tokens (`/v1/auth/refresh`) are stored as hashes and rotated on every use for up to seven days; reusing a spent token, or calling `/v1/auth/logout`, revokes that sign-in. Tenant-owned records continue to use PostgreSQL row-level security.

Run the backend locally:

```powershell
Copy-Item .env.example .env
# Set distinct local passwords for the migration and application database users.
# Generate a unique JWT access secret and set JWT_ACCESS_SECRET in .env:
node -p "require('node:crypto').randomBytes(32).toString('base64url')"
docker compose up -d postgres redis
pnpm --filter @integris/backend db:migrate:dev
pnpm --filter @integris/backend dev
# In a second terminal, start the worker that processes events:
pnpm --filter @integris/worker dev
```

Verify the API:

```powershell
Invoke-RestMethod http://localhost:3001/v1/health
Invoke-RestMethod http://localhost:3001/v1/health/ready
```

The placeholder JWT secret is rejected at startup. Use a unique random value of at least 32 characters for local development and production.

Run the backend tests. The unit tests need nothing running; the end-to-end tests need the database, Redis, the API and the worker, and should only be run against a local database:

```powershell
pnpm --filter @integris/backend test
pnpm --filter @integris/sdk-node build # one end-to-end test uses the SDK
pnpm --filter @integris/backend test:e2e
```

Verify tenant row-level security (the SQL test rolls back its fixture data):

```powershell
Get-Content -Raw backend\prisma\tests\tenant-rls.sql |
  docker compose exec -T postgres psql --username integris_app --dbname integris --set ON_ERROR_STOP=1
```

## Prerequisites

- Node.js 24
- pnpm 10
- Git
- Docker Desktop with Docker Compose

## Initial Setup

```powershell
corepack enable
corepack prepare pnpm@10 --activate
pnpm install
```

## Monorepo Commands

```powershell
pnpm dev
pnpm build
pnpm lint
pnpm test
pnpm format
```
