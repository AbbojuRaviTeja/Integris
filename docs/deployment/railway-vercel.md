# Railway and Vercel deployment

The live version of Integris runs on two hosts:

```
Browser ──> Vercel: web app (Next.js) ──HTTPS──> Railway: API (NestJS) ──> PostgreSQL
                                                         │                    ^
                                                         └──> Redis queue ──> Worker
```

- **Vercel** serves the web app at https://integris-eight.vercel.app. Its server-side routes run in
  Singapore (`sin1`), next to the API.
- **Railway** runs the API, the worker, PostgreSQL 18 and Redis, all in Singapore
  (`asia-southeast1`). The database and Redis are reachable only on Railway's private network.
- Browsers never call the API directly: the web app calls it on their behalf (see `frontend/src/lib/server-api.ts`).

## How a release happens

A push to `main` starts all three deployments:

| Service                     | Built from                            | Before it starts                                                                                        | Start command         | Health check |
| --------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------- | --------------------- | ------------ |
| Web app (Vercel)            | `frontend/` (root directory), Next.js | –                                                                                                       | –                     | –            |
| `integris-api` (Railway)    | `backend/Dockerfile`                  | `node scripts/release.js`: creates the restricted `integris_app` database role, then applies migrations | `node dist/main.js`   | `/v1/health` |
| `integris-worker` (Railway) | `backend/Dockerfile`                  | `node scripts/wait-for-migrations.js`: waits until the API's release step has applied them              | `node dist/worker.js` | –            |

Railway switches traffic to a new API only after its health check passes. If a migration fails,
the release stops and the previous version keeps running.

Other branches get a Vercel preview address (behind Vercel login); Railway deploys `main` only.

## Settings

### Railway variables (on both `integris-api` and `integris-worker`)

| Variable                                                    | Value                                                                                                            |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                                                  | `production`                                                                                                     |
| `LOG_FORMAT`                                                | `json`                                                                                                           |
| `EVENT_PIPELINE`                                            | `redis`                                                                                                          |
| `DATABASE_POOL_SIZE`                                        | `5`                                                                                                              |
| `PGSSLMODE`                                                 | `disable` (private network, no TLS)                                                                              |
| `DATABASE_MIGRATION_URL`                                    | `${{Postgres.DATABASE_URL}}` (the table owner, used for migrations)                                              |
| `APP_DB_PASSWORD`                                           | generated, 64 hex characters                                                                                     |
| `DATABASE_URL`                                              | `postgresql://integris_app:<APP_DB_PASSWORD>@${{Postgres.PGHOST}}:${{Postgres.PGPORT}}/${{Postgres.PGDATABASE}}` |
| `REDIS_URL`                                                 | `${{Redis.REDIS_URL}}?family=0` (`family=0` lets the client use Railway's IPv6 private network)                  |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `TWO_FACTOR_KEY` | generated, long random values                                                                                    |
| `APP_URL`                                                   | `https://integris-eight.vercel.app` (used in emailed links)                                                      |
| `MAIL_FROM`                                                 | `Integris <no-reply@example.com>`                                                                                |
| `RAILWAY_DOCKERFILE_PATH`                                   | `backend/Dockerfile`                                                                                             |

The API also has `API_PORT=8080` and `PORT=8080`; its public domain points at port 8080. The worker
has `WORKER_CONCURRENCY=5`. Secrets live only in Railway; never commit them.

### Vercel

- Root directory `frontend`, framework Next.js, Node 24, function region `sin1`.
- `NEXT_PUBLIC_API_URL=https://integris-api-production.up.railway.app` for production, preview and
  development. It is read when the app is built, so changing it needs a redeploy.

## Not switched on yet

- **Email.** Set `SMTP_URL` (for example `smtps://user:password@smtp.example.com:465`) on both
  Railway services to send verification, password-reset and invitation emails. Without it,
  invitation links are shown in the app to share by hand.
- **Billing.** Set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` on the API.
- **Kafka and ClickHouse.** Optional; the Redis queue and PostgreSQL cover everything at this size.

## Known limits

- **Sign-in rate limit.** Requests reach the API through Vercel and Railway's proxy, so the
  per-visitor sign-in limit counts all visitors together. Fine for a demo; the AWS setup, where
  the web app and the API share a private network, does not have this problem.
- **Log lines that are not errors.** Each API release logs one `healthcheck failed ... connection refused`:
  Railway checks before the API has started listening, and the next check passes. Redis's
  "Memory overcommit must be enabled" and Postgres's "Tini is not running as PID 1" come from
  Railway's hosts and images.

## Checking that it works

```bash
curl https://integris-api-production.up.railway.app/v1/health   # {"status":"ok",...}
curl https://integris-eight.vercel.app/api/health                # {"status":"ok"}
```

For a full check, sign up, add an integration and an API key, send a few events with the
[Node.js SDK](../../packages/sdk-node/README.md), and watch them appear on the dashboard.

## Setting it up again

1. **Railway:** create a project; add PostgreSQL and Redis (`railway add -d postgres`,
   `railway add -d redis`). Add two services from this GitHub repository, `integris-api` and
   `integris-worker`, with the build, pre-deploy and start commands in the table above, and the
   variables listed. Put every service in the same region. Generate a public domain for the API on port 8080.
2. **Vercel:** import the repository, set the root directory to `frontend`, and set
   `NEXT_PUBLIC_API_URL` to the API's Railway address. Deploy.
3. Allow the Railway and Vercel GitHub apps to see the repository, so pushes to `main` deploy.

`render.yaml` in the repository root is an alternative for Render's free plans (no worker); it
is not used by the live deployment.
