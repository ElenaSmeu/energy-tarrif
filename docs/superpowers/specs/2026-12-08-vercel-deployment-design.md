# Deploying the energy-tariff app on Vercel — design

Date: 2026-12-08 · Status: draft, awaiting approval · Comes before: [manual RAG design](2026-12-08-manual-rag-cost-prediction-design.md)

## Intent

Put the existing app (Angular UI + NestJS API + Postgres) on Vercel so the owner's friends can use it from a link. This is the prerequisite for the manual RAG feature, which is designed to run on the same setup.

## Goals

- One Vercel project serves the Angular app and the API under the same domain (`/` and `/api/...`), so the frontend's relative `/api` calls keep working unchanged.
- Prices keep being ingested without a long-running server.
- Local development (embedded Postgres) and `docker compose up` keep working as today.

## Non-goals

- Custom domain, staging environments, multi-region.
- Replacing Docker; it stays for local/self-hosted runs.

## Anti-goals

- A production deploy that runs with the default `JWT_SECRET` or open database credentials.
- Losing the price history the app builds (see "Why it is more than a proxy" in the README).

## Constraints (current app)

- `main.ts` starts a long-running HTTP server (`app.listen`). Vercel runs functions instead.
- `IngestionScheduler` uses `@nestjs/schedule` crons (17:15, 18:30, 21:00 Vienna) plus a run on startup. These don't fire on Vercel.
- `PrismaService` uses `@prisma/adapter-pg` with a plain connection string. Serverless needs a pooled connection.
- The frontend is served by nginx, which proxies `/api` to the API and falls back to `index.html` for client routes.
- `JWT_SECRET` falls back to a default with only a warning.

## Design

### Hosting layout

- One Vercel project, root at the monorepo root.
- **Frontend:** Angular build output (`app/dist/app/browser`) as static files. A rewrite sends unknown non-`/api` paths to `index.html` (replaces nginx's SPA fallback).
- **API:** the Nest app exported as a single request handler (Nest on its Express adapter, created once per warm instance and reused) behind a catch-all function for `/api/*`. If Vercel's own NestJS support fits the monorepo, the builder may use that instead. `main.ts` stays for local and Docker.
- Function `maxDuration` raised for the routes that need it (ingestion now; manual import and chat later).

### Database

- Hosted Postgres from the Vercel Marketplace (Neon), Vienna-near region (EU).
- Runtime uses the **pooled** connection string (`DATABASE_URL`); migrations use the **direct** one (`DIRECT_DATABASE_URL`).
- `prisma migrate deploy` runs in the Vercel build step, followed by the idempotent seed (demo user).

### Price ingestion

- **Vercel Cron** calls `POST /api/ingestion/cron`, protected by the `CRON_SECRET` header that Vercel sends. Cron schedules are in UTC: pick times that land after the day-ahead prices are published in both CET and CEST (e.g. 16:30 and 20:00 UTC).
- **Fallback for plan limits:** if the plan only allows daily, imprecise cron runs, ingestion also runs lazily. When a request needs tomorrow's prices after ~17:30 Vienna and they're missing, trigger one ingestion run, throttled through the existing `IngestionRun` table (no more than one every 15 minutes).
- The cron decorators and startup run are disabled on Vercel (`INGEST_ON_START=false`, scheduler not registered when `VERCEL` is set).

### Configuration and secrets

- Vercel env vars: `DATABASE_URL`, `DIRECT_DATABASE_URL`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `SMARTENERGY_URL`, `CRON_SECRET`, optional `DEMO_PASSWORD`. (The RAG feature adds `ANTHROPIC_API_KEY`, `VOYAGE_API_KEY`, `BLOB_READ_WRITE_TOKEN`, `AI_ALLOWED_EMAILS`.)
- In production (`NODE_ENV=production`), the API **refuses to start** with the default or a short `JWT_SECRET` instead of only warning.
- Add `.env.example` documenting all of the above (the README already references it, but it doesn't exist).

### Details to check during the build

- Swagger UI static assets under a function: if they don't load, serve the JSON only or use a CDN-hosted UI.
- `bcrypt` is a native module. If it fails to bundle, switch to `bcryptjs` (hashes stay compatible).
- Prisma's generated client and query engine must be included in the function bundle.

### Testing

- Existing unit and e2e suites unchanged (they don't touch Vercel).
- New: a test for the cron endpoint's secret check and the lazy-ingestion throttle.
- Manual check after the first deploy: login, demo, today's prices, history, a recommendation, and one cron run visible in `GET /api/ingestion/runs`.

## Approaches considered

| | Approach | Trade-off |
|---|---|---|
| **Chosen** | Everything on Vercel: static Angular + Nest as a function + Neon + Vercel Cron | One place, one link, free tier friendly. Needs the serverless adaptations above. |
| Alt | Angular on Vercel, API on a container host (e.g. Fly.io/Render) | API runs unchanged with its crons, but there are two providers and cross-origin calls/CORS. |

The owner asked for Vercel; the alternative stays available if serverless limits bite.

## Calls made in this doc (owner to check)

- Neon (via the Vercel Marketplace) as the database, EU region.
- Lazy ingestion as a fallback for cron limits.
- Production refuses a default `JWT_SECRET`.

## Left to the builder

Exact cron times, the handler wiring (custom handler vs Vercel's Nest support), Neon plan, and build command details.
