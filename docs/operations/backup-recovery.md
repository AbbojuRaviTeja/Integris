# Backup and disaster recovery

## What must survive

| Data | Where | Can it be rebuilt? |
| --- | --- | --- |
| Accounts, workspaces, integrations, incidents, settings, audit log, plan and usage | PostgreSQL | No. This is the data to protect |
| Events waiting to be processed | Redis queue | Partly: events not yet stored are lost if Redis is lost. Senders retry on errors, but events already accepted (202) and not yet stored are not recoverable |
| Failed batches kept for replay | PostgreSQL | No (same as above) |
| Analytics copy of events | ClickHouse (not used at first) | Yes, from PostgreSQL events inside the retention period |
| Secrets | Secrets Manager (generated ones are also in Terraform state) | Generated: yes, by re-creating them (but changing `JWT_ACCESS_SECRET` signs everyone out and changing `TWO_FACTOR_KEY` makes everyone set up two-step verification and notification/issue tokens unreadable again). Keys typed by hand (Stripe, SMTP): from the provider |
| Infrastructure | Terraform code + state | Yes from code. The state bucket is versioned |

## Targets (proposals, to be agreed)

* **RPO** (most data we accept losing): **5 minutes** for PostgreSQL, using point-in-time recovery
  (RDS keeps transaction logs; production keeps 14 days of backups, staging 7).
  For events still in Redis: up to the queue's contents (typically seconds under normal load).
* **RTO** (time to be working again): **4 hours** for losing the database (restore to a new instance,
  point the application at it); **30 minutes** for losing the application containers (redeploy).

These are targets. The restore time on a production-sized database has not been measured.

## What is configured

* RDS automated backups with point-in-time recovery, encrypted, final snapshot on deletion, deletion protection.
* Production database in two zones (automatic failover for a zone failure).
* Redis snapshots daily (3 kept) and a replica in production. Redis is configured with `noeviction`, so a full
  cache refuses new events (the API answers 503/429 and senders retry) instead of silently dropping them.
* Images are immutable and kept (30), so a bad release can be rolled back without rebuilding.
* A private, encrypted, versioned S3 bucket for manual exports (`integris-<env>-backups-<account>`).

## Restore test

`infrastructure/scripts/backup-restore-test.sh` takes a backup of the **local** database, restores it into a
separate scratch database, compares the row count of every table, and removes the scratch database.

Result of the run on 2026-12-20 (local development database, so small): **26 tables compared, all row counts
equal; backup 5 s (2.1 MB), restore 16 s. Passed.** This proves the backup procedure and the schema restore;
it does not prove RDS point-in-time recovery, which can only be tested on AWS.

**To do on staging, quarterly and after any major change:** restore the latest automated backup to a new instance
(`aws rds restore-db-instance-to-point-in-time`), run `backend/scripts/release.js` against it, start a copy of the
API against it, and check sign-in and the dashboard. Record the time it took here.

## Disaster scenarios

| Scenario | What happens | Action |
| --- | --- | --- |
| One container dies | ECS starts another; the load balancer stops using it meanwhile | None |
| A bad release | Health checks fail, ECS rolls back by itself; or a person re-runs Deploy with the old tag | See the runbook |
| A zone is lost (production) | RDS fails over; containers run in both zones; Redis fails over to the replica | Watch alarms |
| Redis is lost | API answers 503 for ingestion and sign-in until it returns (sign-in limits fail closed on purpose). Queued events are lost | Wait for failover or recreate; ask customers to resend if needed |
| Database corrupted or data deleted by mistake | | Restore to a point just before, into a **new** instance; compare; switch the application's `DATABASE_URL` secret to it and redeploy. Never restore over the live one |
| A region is lost | Not covered. Recovery would mean rebuilding in another region from Terraform and the last cross-region copy, which is not set up | Accepted risk for now |
| Secrets exposed | | Rotate (see the runbook), revoke API keys, force sign-out with `sessionsRevokedAt` |
