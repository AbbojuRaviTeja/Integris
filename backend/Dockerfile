# One image for the API, the worker and database migrations.
# Build from the repository root: docker build -f backend/Dockerfile .
FROM node:24-slim

RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable

WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
COPY worker/package.json worker/
COPY packages/event-contracts/package.json packages/event-contracts/
COPY packages/sdk-node/package.json packages/sdk-node/
COPY packages/shared-config/package.json packages/shared-config/
COPY packages/shared-types/package.json packages/shared-types/
RUN pnpm install --frozen-lockfile --filter @integris/backend

COPY backend backend
RUN pnpm --filter @integris/backend db:generate && pnpm --filter @integris/backend build

ENV NODE_ENV=production
WORKDIR /app/backend
USER node
EXPOSE 3001
CMD ["node", "dist/main.js"]
