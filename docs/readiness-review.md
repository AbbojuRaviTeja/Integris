# Production readiness review

Written 2026-12-21. **Verdict: not ready to launch.** The application and its safety features work and are tested
locally. Nothing has been deployed, and several things that decide readiness can only be proved on AWS.
Everything below was actually run unless marked otherwise.

## Passed (evidence from real runs)
* Backend unit tests: 144 passed. Unit coverage 71.0% lines, 88.3% branches, 77.7% functions (no combined coverage with API tests).
* API tests against real PostgreSQL and Redis: 77 passed (before the issue-tracker and ownership-transfer tests were added; those files passed when run alone: issues 4/4, invitations 2/2). Kafka path: 70/70 earlier in Part 2, not repeated after Part 3.
* Failure tests: with Redis or PostgreSQL stopped, readiness reports 503, liveness stays 200, requests fail fast, and everything recovers by itself.
* Local backup and restore: 26 tables restored with equal row counts (backup 5 s, restore 16 s on a small local database; not a production RTO).
* Backend Docker image: builds, runs as non-root, passes its health check, API runs with a read-only root filesystem, the worker starts, and the release script (create app role, run migrations) works from the image with a read-only root.
* Frontend Docker image: builds, runs as non-root, answers 200 on `/login`.
* Prometheus rules (17) pass `promtool`; Grafana dashboard JSON parses; monitoring compose profile validates.
* Terraform: `bootstrap` validates.
* Frontend typecheck and lint clean.

## Failed or found broken during this work (and fixed)
* The release script could not find the Prisma CLI in the production image (it was a dev dependency), and then tried to download its engine at start-up. Fixed: the CLI is a normal dependency and the engine is fetched at build time. Verified.
* Several browser-test failures (unreachable reset page, ambiguous labels) were fixed.

## Not verified (do not assume these work)
* **Terraform `validate` for staging and production did not finish**: the machine's disk filled up (100%) and Docker stopped. Only `bootstrap` is confirmed. No `plan` or `apply` has ever been run, so IAM policies, security groups, TLS to the database and the ECS task settings are untested on AWS.
* The full browser test suite has not been re-run since the notification, billing and issue-tracker pages were added (the last full run: 14 passed, 1 failed, then fixed).
* The full API suite was not re-run as one piece after the last tests were added.
* Stripe is tested only with locally signed webhooks; checkout and portal were never called. GitHub and Jira only against local fakes. Slack and email delivery only via the generic path and the mail capture file.
* The GitHub Actions deploy workflow, OIDC role, environment approval and rollback have never run.
* Load and capacity: not re-run for Part 3 (rate limits, plan checks, metrics add work per request). No new numbers are claimed.
* Cost figures in `docs/deployment/aws.md` are estimates and must be checked against the AWS pricing page and a Terraform plan.

## Known limitations
* Without Kafka, events accepted into Redis and not yet processed are lost if Redis loses its data (the ElastiCache setup has no persistence guarantee comparable to a database). Acceptable only at the first stage.
* Single region, no cross-region failover. Recovery relies on RDS backups; the real RTO and RPO are unmeasured.
* No web application firewall, no synthetic uptime probe, no AWS-level metrics collector for the dashboards (CloudWatch alarms exist; Grafana covers application metrics).
* Open dependency audit findings (`effect`, `tar`), see `docs/security/security-review.md`.
* GitHub and Jira use personal API tokens, not OAuth apps.
* Plan limits and prices are proposals, not decisions.

## Before launch (needs the owner)
1. Free disk space, re-run validation, all test suites and the browser suite.
2. Decide: plan limits, Stripe products and price ids, domain and hosted zone, alarm email, GitHub repository for deployment, security contact.
3. Run `terraform plan` for staging, review it and the cost, apply to **staging only**, run the smoke test and a restore test there, and a load test against it.
4. Only then consider production, with the approval gate in the deploy workflow.
