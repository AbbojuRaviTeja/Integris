# The web app. Build from the repository root:
#   docker build -f frontend/Dockerfile -t integris-frontend .
# Two stages: the final image has the built app and its runtime packages, not the compiler or sources.

FROM node:24-slim AS base
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
COPY worker/package.json worker/
COPY apps/integration-simulator/package.json apps/integration-simulator/
COPY packages/sdk-node/package.json packages/sdk-node/
COPY packages/event-contracts/package.json packages/event-contracts/

FROM base AS production-dependencies
RUN pnpm install --frozen-lockfile --prod --filter @integris/frontend...

FROM base AS build
RUN pnpm install --frozen-lockfile --filter @integris/frontend...
COPY frontend frontend
# Where the web app's server reaches the API. Next.js fixes this value at build time.
ARG NEXT_PUBLIC_API_URL=http://api:3001
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
RUN pnpm --filter @integris/frontend build

FROM base AS runtime
ENV NODE_ENV=production
COPY --from=production-dependencies /app/node_modules node_modules
COPY --from=production-dependencies /app/frontend/node_modules frontend/node_modules
COPY --from=build /app/frontend/.next frontend/.next
COPY frontend/next.config.ts frontend/package.json frontend/
WORKDIR /app/frontend
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/login').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "node_modules/next/dist/bin/next", "start"]
