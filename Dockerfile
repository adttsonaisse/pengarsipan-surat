# syntax=docker/dockerfile:1
# Base is pinned to alpine 3.22: later alpine releases dropped postgresql16-client,
# and the client major version must match the postgres:16 server for pg_dump/pg_restore.

# ---- deps: full dependency tree (dev deps needed for the build) ----
FROM node:22-alpine3.22 AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# ---- builder: Next.js standalone build + worker/migrator bundles ----
FROM node:22-alpine3.22 AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build && npm run build:workers

# ---- runner: minimal runtime image ----
FROM node:22-alpine3.22 AS runner
RUN apk add --no-cache ghostscript postgresql16-client tzdata
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    TZ=Asia/Jakarta \
    HOSTNAME=0.0.0.0 \
    PORT=3000 \
    GS_BINARY_PATH=/usr/bin/gs \
    LOCAL_STORAGE_DIR=/app/storage \
    TMPDIR=/app/tmp

RUN addgroup -S -g 1001 earsip && adduser -S -u 1001 -G earsip earsip \
    && mkdir -p /app/storage /app/tmp \
    && chown -R earsip:earsip /app

# Standalone server (includes the traced node_modules), then static assets,
# public files, SQL migrations and the bundled worker/migrator scripts.
COPY --from=builder --chown=earsip:earsip /app/.next/standalone ./
COPY --from=builder --chown=earsip:earsip /app/.next/static ./.next/static
COPY --from=builder --chown=earsip:earsip /app/public ./public
COPY --from=builder --chown=earsip:earsip /app/drizzle ./drizzle
COPY --from=builder --chown=earsip:earsip /app/dist ./dist

USER earsip
VOLUME ["/app/storage"]
EXPOSE 3000
CMD ["node", "server.js"]
