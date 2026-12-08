# Build context is the workspace root (energy-tarrif/):
#   docker build -f services/energy-prices/Dockerfile .
FROM node:26-slim AS build
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# Manifests first for layer caching. prisma.config.ts + schema must exist before
# `npm ci` because the service's postinstall runs `prisma generate`.
COPY package.json package-lock.json ./
COPY packages/shared-types/package.json packages/shared-types/
COPY services/energy-prices/package.json services/energy-prices/prisma.config.ts services/energy-prices/
COPY services/energy-prices/prisma services/energy-prices/prisma
RUN npm ci --workspace services/energy-prices --include-workspace-root

COPY packages/shared-types packages/shared-types
COPY services/energy-prices services/energy-prices
RUN npm run build --workspace services/energy-prices

# Runtime keeps the full node_modules on purpose: the entrypoint needs the
# prisma CLI (migrate deploy) and tsx (the seed is TypeScript, run by `prisma db seed`).
FROM node:26-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
COPY --from=build /app /app
WORKDIR /app/services/energy-prices
EXPOSE 3000
# Seed is an idempotent upsert, so it is safe on every start.
CMD ["sh", "-c", "npx prisma migrate deploy && npx prisma db seed && node dist/main.js"]
