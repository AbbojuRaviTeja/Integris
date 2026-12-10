# The web app. Build from the repository root: docker build -f frontend/Dockerfile .
FROM node:24-slim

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
RUN pnpm install --frozen-lockfile --filter @integris/frontend

COPY frontend frontend
# Where the web app's server reaches the API. Next.js fixes this value at build time.
ARG NEXT_PUBLIC_API_URL=http://api:3001
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
RUN pnpm --filter @integris/frontend build

ENV NODE_ENV=production
WORKDIR /app/frontend
USER node
EXPOSE 3000
CMD ["node", "node_modules/next/dist/bin/next", "start"]
