# syntax=docker/dockerfile:1
# BuildFlow API image. Build from the repository root:
#   docker build -f apps/api/Dockerfile -t buildflow-api .
# The same image runs the API (default command) and migrations
# (command: node dist/database/migrate.js).

ARG NODE_IMAGE=node:24-alpine3.24

FROM ${NODE_IMAGE} AS base
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /repo

FROM base AS build
# Manifests first, so dependency installation is cached until they change.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/contracts/package.json packages/contracts/
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile --filter "@buildflow/api..."
COPY packages/contracts packages/contracts
COPY apps/api apps/api
RUN pnpm --filter @buildflow/contracts build \
 && pnpm --filter @buildflow/api build \
 && pnpm --filter @buildflow/api deploy --prod /out \
 && rm -f /out/pnpm-lock.yaml /out/pnpm-workspace.yaml

FROM ${NODE_IMAGE} AS runtime
ARG BUILDFLOW_VERSION=dev
LABEL org.opencontainers.image.title="buildflow-api" \
      org.opencontainers.image.version="${BUILDFLOW_VERSION}"
ENV NODE_ENV=production \
    PORT=3001 \
    CHROMIUM_PATH=/usr/bin/chromium
# Headless Chromium renders quotation PDFs (ADR 0001, decision 10); DejaVu covers ő and ű.
RUN apk add --no-cache chromium font-dejavu
WORKDIR /app
# Application files stay owned by root (read-only for the app user);
# only the file storage directory is writable.
COPY --from=build /out ./
RUN mkdir -p /app/storage && chown node:node /app/storage
USER node
EXPOSE 3001
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3001)+'/api/v1/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "dist/main.js"]
