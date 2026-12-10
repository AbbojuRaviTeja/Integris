# Deployment

`docker-compose.prod.yml` runs the whole application on one Linux server: web app, API, worker, PostgreSQL and Redis.

## What you need

- A server with Docker and at least 2 GB of memory
- A domain name, to serve the app over HTTPS

## 1. Get the code

```bash
git clone https://github.com/AbbojuRaviTeja/Integris.git
cd Integris
```

## 2. Create the settings file

```bash
cat > .env.production <<EOF
POSTGRES_MIGRATION_PASSWORD=$(openssl rand -hex 24)
POSTGRES_APP_PASSWORD=$(openssl rand -hex 24)
JWT_ACCESS_SECRET=$(openssl rand -hex 32)
TWO_FACTOR_KEY=$(openssl rand -hex 32)
APP_URL=https://app.example.com
# Optional, to email invitations
SMTP_URL=
MAIL_FROM=
EOF
chmod 600 .env.production
```

Replace `APP_URL` with your own address. Keep a copy of this file somewhere safe: without the same passwords and keys, the stored data cannot be used.

## 3. Start

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml up -d --build
```

The database is migrated automatically before the API starts. The web app listens on port 3000 and the API on port 3001.

## 4. Add HTTPS

Sign-in cookies are marked secure, so a public deployment must use HTTPS. [Caddy](https://caddyserver.com/) gets certificates automatically. With two DNS records pointing at the server, this `Caddyfile` is enough:

```
app.example.com {
    reverse_proxy localhost:3000
}

api.example.com {
    reverse_proxy localhost:3001
}
```

Allow only ports 80 and 443 through the server's firewall, using your hosting provider's firewall settings. Applications using the SDK send events to `https://api.example.com`.

## Handling more traffic

Run more copies. A load balancer in front of the API shares requests between them.

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml up -d --scale api=2 --scale worker=3
```

Add workers when events wait too long; add APIs when sending events gets slow. Each copy opens up to `DATABASE_POOL_SIZE` database connections (default 10), and PostgreSQL allows 100.

## Keeping the database small

Events are kept forever unless you say otherwise. To delete those older than 90 days, add this to `.env.production` and start again:

```text
EVENT_RETENTION_DAYS=90
```

Events that belong to an incident are kept. Deleted events cannot be brought back, except from a backup.

## Updating

```bash
git pull
docker compose --env-file .env.production -f docker-compose.prod.yml up -d --build
```

## Backups

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml \
  exec -T postgres pg_dump -U integris_migrator integris > backup.sql
```
