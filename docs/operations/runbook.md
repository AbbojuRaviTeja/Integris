# Operations runbook

Short instructions for the things that go wrong. Each says how to see it, what to do, and how to confirm.

## Where to look
* Alarms arrive by email (SNS). Grafana/Prometheus locally; CloudWatch dashboards and logs in AWS.
* Logs: CloudWatch Logs `/integris/<env>/api|worker|web|migrate`. Search by `requestId` for one request.
* `GET /v1/health/ready` on a container says which dependency is down (database, redis, clickhouse, worker).

## A release went wrong
1. See: smoke test failed, or alarm `alb_5xx` / `alb_unhealthy_api`.
2. ECS stops a release whose new containers never become healthy and rolls back by itself.
3. If it is already live and bad: run the Deploy workflow by hand with `environment` and `tag` set to the last good commit id.
4. Confirm: smoke test passes, alarms clear.
5. If a migration ran, the older code runs against the newer schema; migrations are written to allow this (`docs/deployment/migrations.md`).

## Events are accepted but nothing appears
Alarm `worker_running`, or `WorkerDown`/`QueueBacklog`. Check that a worker service has a running task and read its logs. Events wait safely in Redis meanwhile. Restart: `aws ecs update-service --force-new-deployment`.

## Redis full or down
Alarm `redis_memory`. Ingestion returns 429/503 (this is on purpose: nothing is dropped silently). Find out why (worker stopped? sudden load?), start the worker, or move to a larger node type through Terraform. Sign-in also fails while Redis is down.

## Database problems
Alarms `db_cpu`, `db_storage`, `db_connections`. Storage grows on its own up to five times the starting size. For connection limits, check the number of API and worker containers times `DATABASE_POOL_SIZE`. For long queries, use Performance Insights.

## A customer's API key leaked
They revoke it in Settings > API keys (or an admin does). A new key can be created in the same page. The Activity log shows when it was created and used to rotate.

## Secrets exposed or an employee leaves
* Sign everyone out: update `sessionsRevokedAt` (for one user: they use "Sign out everywhere"; for all users, run `UPDATE users SET sessions_revoked_at = now()` through the migration task, with a second person watching).
* `JWT_ACCESS_SECRET`: change the secret, restart; everyone must sign in again.
* Database passwords: change in Secrets Manager and in RDS, run the release script (it re-sets the application role's password), restart.
* Stripe/SMTP keys: rotate with the provider, update the secret, restart.

## Suspected account takeover of a customer
Look at their Activity page (sign-ins with addresses, key and member changes). Remove unknown members, rotate API keys, ask the owner to change the password and turn on two-step verification.

## After any incident
Write a short note: what happened, how it was noticed, how long, what changed. If it used up error budget, follow `docs/operations/slo.md`.
