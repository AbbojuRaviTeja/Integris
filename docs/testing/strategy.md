# Testing strategy

What each kind of test is for, where it lives, how to run it, and what it does **not** cover. Every number below
comes from a real run on 2026-12-20 on a development machine.

| Kind | What it checks | Where | Run | Latest result |
| --- | --- | --- | --- | --- |
| Unit | Pure rules: detection, failure reasons, health, plans, webhook signing, redaction, SSRF address checks, TOTP | `backend/test/unit`, `packages/sdk-node/test` | `pnpm --filter @integris/backend test` | 144 passed |
| API / integration | The real API and worker against real PostgreSQL and Redis: auth, tenants, ingestion, incidents, notifications, billing, issues | `backend/test/e2e` | start API + worker, then `pnpm --filter @integris/backend test:e2e` | 77 passed on the Redis path (the Kafka path passed 70 earlier in Part 2; not re-run after the Part 3 changes) |
| Contract | The event contract and response shapes stay stable | `event-contract.test.js`, `response-schemas.test.js`, `packages/event-contracts` | with the e2e suite | included above |
| Browser end-to-end | Real browser, built web app: sign-up, sign-in, password reset, email confirmation, two-step verification, integrations, incidents, phone width, security headers | `frontend/e2e` (Playwright) | `pnpm --filter @integris/frontend test:e2e` | last full run: 14 passed, 1 failed (a routing bug in the new reset page, since fixed); the fixed test and 3 related ones passed on the re-run, a complete re-run after the notification, billing and tracker pages was **not** done |
| Security | Cross-workspace access, key revocation, sign-in limits, session revocation, headers, reset-token reuse, SSRF address blocking | `security.test.js`, `account-security.test.js`, `safe-http.test.js` | with the above | included above |
| Failure and recovery | PostgreSQL and Redis stopped: not ready, process alive, fast failure, automatic recovery | `backend/test/failure` | `pnpm --filter @integris/backend test:failure` (briefly stops local containers) | 2 passed |
| Backup restore | A backup restores to the same row counts | `infrastructure/scripts/backup-restore-test.sh` | run by hand | passed (26 tables) |
| Load and capacity | Throughput and latency under load | `load-tests` (k6) | see `docs/system-design/performance-benchmarks.md` | measured in Part 2; **not repeated** for Part 3 changes (rate limiting, plan checks and metrics add work to every request) |

## Coverage
Unit tests only, measured with Node's built-in coverage (`node --experimental-test-coverage`, generated code excluded):
**lines 71.0%, branches 88.3%, functions 77.7%.** The API tests exercise most of the rest (controllers, services,
database access), but there is no combined measurement, so the true figure is higher than 71% by an unknown amount.
There is no coverage gate in CI.

## Known gaps
* Stripe calls are not tested against Stripe (no test account used): checkout and portal creation are untested; webhook
  signature checking, idempotency, and plan changes are tested with locally signed messages.
* GitHub and Jira are tested against local fake servers, not the real services.
* Slack and email delivery are tested via the generic path and the mail capture file; no real Slack workspace or mail server.
* Private-network blocking is unit tested; the end-to-end tests run with a test-only switch that allows a local receiver.
* No automated test of the Terraform or of the pipeline; the Docker images were built but their running behaviour in
  ECS was not exercised.
* The three-instance behaviour (several API containers, rate limits shared through Redis) was tested in Part 2 only.
