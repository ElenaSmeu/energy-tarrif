# Build context is the workspace root (energy-tarrif/):
#   docker build -f app/Dockerfile .
FROM node:26-slim AS build
WORKDIR /app

# Manifests first for layer caching. Only app + shared-types (+ root) are installed,
# so the API's prisma postinstall is never triggered.
COPY package.json package-lock.json ./
COPY packages/shared-types/package.json packages/shared-types/
COPY app/package.json app/
RUN npm ci --workspace app --include-workspace-root

COPY packages/shared-types packages/shared-types
COPY app app
RUN npm run build -w app

FROM nginx:alpine AS runtime
COPY app/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/app/dist/app/browser /usr/share/nginx/html
EXPOSE 80
