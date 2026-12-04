# syntax=docker/dockerfile:1
# BuildFlow web image: the Angular app served by nginx, which also proxies /api
# to the API container. Build from the repository root:
#   docker build -f apps/web/Dockerfile -t buildflow-web .

ARG NODE_IMAGE=node:24-alpine3.24
ARG NGINX_IMAGE=nginxinc/nginx-unprivileged:1.30-alpine3.24

FROM ${NODE_IMAGE} AS build
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/contracts/package.json packages/contracts/
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile --filter "@buildflow/web..."
COPY packages/contracts packages/contracts
COPY apps/web apps/web
RUN pnpm --filter @buildflow/contracts build \
 && pnpm --filter @buildflow/web build

FROM ${NGINX_IMAGE} AS runtime
ARG BUILDFLOW_VERSION=dev
LABEL org.opencontainers.image.title="buildflow-web" \
      org.opencontainers.image.version="${BUILDFLOW_VERSION}"
COPY deploy/nginx/default.conf /etc/nginx/conf.d/default.conf
COPY deploy/nginx/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=build /repo/apps/web/dist/web/browser /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
  CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8080/healthz"]
