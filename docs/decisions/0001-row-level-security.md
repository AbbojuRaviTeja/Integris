# 1. Enforce tenant isolation in the database

## Context

Many organizations share one database. A single query that forgets to filter by organization would leak another customer's data.

## Decision

Use PostgreSQL row-level security on tenant-owned tables. Each request runs in a transaction that sets the current organization, and the application connects as a database user that cannot bypass the policies. Role checks stay in the API.

## Consequences

- A missing filter returns no rows instead of another organization's rows.
- Every tenant query must run inside `withOrganization`.
- New tables need a policy in their migration.
- One database serves everyone, which is simpler to run than a database per customer.
