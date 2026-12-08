# Integris AI

Integris AI is an API integration failure intelligence platform that monitors third-party API integrations and provides deterministic failure detection.

## Repository Structure

- `frontend`: Next.js customer dashboard.
- `backend`: NestJS modular monolith.
- `worker`: Background BullMQ job processor.
- `packages/shared-types`: Shared TypeScript domain types.
- `packages/event-contracts`: API event schemas and contracts.
- `packages/sdk-node`: Customer Node.js telemetry SDK.
- `packages/shared-config`: Shared formatting and configuration.
- `infrastructure/docker`: Container configuration.
- `docs`: Architecture and technical documentation.

## Frontend Status

The Next.js dashboard currently includes an overview, integration list, and incident list. Its records and metrics are clearly labeled sample data; they are not connected to a backend or live provider yet. Integration filtering and the dashboard chart time-range selector are interactive.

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

## Backend Status

The NestJS API currently exposes liveness at `GET /v1/health`, database readiness at `GET /v1/health/ready`, and Swagger UI at `/docs`. The Prisma schema covers users, organizations, memberships, integrations, API keys, events, incidents, and audit logs. Tenant-owned tables use PostgreSQL row-level security, and `PrismaService.withOrganization` sets the transaction-local organization context. Application-level authentication and membership authorization are still required before adding customer-facing data endpoints.

Run the backend locally:

```powershell
Copy-Item .env.example .env
# Set distinct local passwords for the migration and application database users.
docker compose up -d postgres
pnpm --filter @integris/backend db:migrate:dev
pnpm --filter @integris/backend dev
```

Verify the API:

```powershell
Invoke-RestMethod http://localhost:3001/v1/health
Invoke-RestMethod http://localhost:3001/v1/health/ready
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
