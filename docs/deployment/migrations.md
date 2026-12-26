# Database migrations

* Migrations are SQL files in `backend/prisma/migrations`, applied in order by `prisma migrate deploy`.
* In AWS they run as their own task (`backend/scripts/release.js`) **before** new containers start. The task
  first makes sure the application's database role exists with the right password and without the right to
  bypass row-level security, then applies pending migrations. A failure stops the release.
* The application connects as a restricted role (`integris_app`); migrations run as the table owner.
  Every migration that adds a table must also enable row-level security and grant the application role
  exactly what it needs (see the existing migrations for the pattern).
* **Compatible changes only.** During a release the old and new code run side by side, and rolling back
  runs the old code against the new schema. So: add columns as optional or with defaults; deploy code that
  uses them; remove old columns in a later release. Never rename or drop in one step.
* Before a risky migration on production, take a manual snapshot (see `docs/operations/backup-recovery.md`).
