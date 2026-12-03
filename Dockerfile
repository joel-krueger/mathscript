# syntax=docker/dockerfile:1
# T12.5: production images. One build stage, two images:
#   api      the API, serving the built web app too (one origin). Also runs the scheduled jobs.
#   migrate  applies database migrations and syncs the skill catalog, then exits (run on deploy).
#
#   docker build --target api -t mathscript-api .
#   docker build --target migrate -t mathscript-migrate .
#
# Behind a TLS-inspecting proxy, pass its CA as a build secret (used only while installing):
#   docker build --secret id=extra_ca,src=/path/to/ca.pem --build-arg HTTPS_PROXY=... .

ARG NODE_IMAGE=node:22-bookworm-slim
# The build's version (git tag or commit, set by CI): shown by /health, tagged on reported errors.
ARG APP_VERSION=dev

FROM ${NODE_IMAGE} AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable
WORKDIR /repo
# Dependencies first, so source changes don't reinstall them.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/curriculum/package.json packages/curriculum/
COPY packages/generators/package.json packages/generators/
COPY packages/shared/package.json packages/shared/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store --mount=type=secret,id=extra_ca \
    if [ -f /run/secrets/extra_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/extra_ca; fi; \
    pnpm install --frozen-lockfile --ignore-scripts
COPY . .
ARG APP_VERSION
ENV VITE_APP_VERSION=${APP_VERSION}
RUN pnpm --filter @mathscript/api db:generate \
 && pnpm --filter @mathscript/api build \
 && pnpm --filter @mathscript/web build \
 && pnpm --filter @mathscript/curriculum catalog:check
# Only the API's runtime dependencies (dist/ bundles the workspace packages).
RUN --mount=type=cache,id=pnpm,target=/pnpm/store --mount=type=secret,id=extra_ca \
    if [ -f /run/secrets/extra_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/extra_ca; fi; \
    pnpm --filter @mathscript/api deploy --legacy --prod --ignore-scripts /prod/api

FROM build AS migrate
WORKDIR /repo/apps/api
ENV NODE_ENV=production MATHSCRIPT_CURRICULUM_DIR=/repo/packages/curriculum
USER node
CMD ["sh", "-c", "./node_modules/.bin/prisma migrate deploy && node dist/cli/catalog-sync.js"]

FROM ${NODE_IMAGE} AS api
ARG APP_VERSION
LABEL org.opencontainers.image.source="https://github.com/joel-krueger/mathscript" \
      org.opencontainers.image.version="${APP_VERSION}"
ENV NODE_ENV=production \
    APP_VERSION=${APP_VERSION} \
    HOST=0.0.0.0 \
    PORT=3000 \
    WEB_DIST_DIR=/app/web \
    MATHSCRIPT_CURRICULUM_DIR=/app/curriculum
WORKDIR /app
COPY --from=build /prod/api/package.json ./
COPY --from=build /prod/api/node_modules ./node_modules
COPY --from=build /repo/apps/api/dist ./dist
COPY --from=build /repo/apps/web/dist ./web
COPY --from=build /repo/packages/curriculum/catalog ./curriculum/catalog
COPY --from=build /repo/packages/curriculum/lessons ./curriculum/lessons
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "--enable-source-maps", "dist/server.js"]
