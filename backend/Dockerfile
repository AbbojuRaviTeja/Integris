# One image for the API, the worker and database migrations.
# Build from the repository root:  docker build -f backend/Dockerfile -t integris-backend .
#
# Three stages, so the final image holds only what runs: no compiler, no test tools, no source,
# and no secrets (all settings arrive as environment variables when the container starts).

FROM node:24-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
COPY worker/package.json worker/
COPY apps/integration-simulator/package.json apps/integration-simulator/
COPY packages/sdk-node/package.json packages/sdk-node/
COPY packages/event-contracts packages/event-contracts/

# Only what the program needs when it runs.
FROM base AS production-dependencies
RUN pnpm install --frozen-lockfile --prod --filter @integris/backend...
# Fetch the migration engine now, so a release never has to download anything (and the running user
# cannot, nor needs to, write into node_modules).
RUN cd backend && node node_modules/prisma/build/index.js --version

# Everything, to compile.
FROM base AS build
RUN pnpm install --frozen-lockfile --filter @integris/backend...
COPY backend backend
RUN pnpm --filter @integris/backend db:generate && pnpm --filter @integris/backend build

FROM base AS runtime
ENV NODE_ENV=production
COPY --from=production-dependencies /app/node_modules node_modules
COPY --from=production-dependencies /app/backend/node_modules backend/node_modules
COPY --from=production-dependencies /app/packages packages
COPY --from=build /app/backend/dist backend/dist
# The certificate authority that signs the managed database's certificates, so connections to it
# are encrypted and also checked (the public bundle is published by AWS).
ADD https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem /app/certs/rds-ca.pem
# Readable by the unprivileged user the program runs as. Set here rather than with ADD --chmod,
# which some builders ignore, leaving the file readable by root only.
RUN chmod 755 /app/certs && chmod 644 /app/certs/rds-ca.pem
ENV NODE_EXTRA_CA_CERTS=/app/certs/rds-ca.pem
# For `prisma migrate deploy`, run as a separate step before a release (see docs/deployment).
COPY backend/prisma backend/prisma
COPY backend/prisma.config.ts backend/package.json backend/
COPY backend/scripts backend/scripts
WORKDIR /app/backend
USER node
EXPOSE 3001 9464
# Ready to serve means the API answers; the platform restarts the container if this keeps failing.
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3001/v1/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
# Logs as JSON lines, with request ids, and with secrets removed.
ENV LOG_FORMAT=json
CMD ["node", "dist/main.js"]
