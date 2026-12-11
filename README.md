# Energy Tariff

[![CI](https://github.com/ElenaSmeu/es-website/actions/workflows/energy-tariff-ci.yml/badge.svg)](https://github.com/ElenaSmeu/es-website/actions/workflows/energy-tariff-ci.yml)

Dashboard for Austrian dynamic electricity prices (smartENERGY, 15-minute slots). A NestJS service ingests the day-ahead prices on a schedule and stores them in Postgres. An Angular app shows today's prices, price alerts, and the cheapest time to run your appliances.

Why it is more than a proxy:

- **It builds a price history the upstream API does not keep.** smartENERGY only serves the current prices. Every ingestion run upserts the slots into Postgres, so the history page (daily min/avg/max over any range up to a year) grows over time.
- **Alerts** (price above/below a threshold) are evaluated against stored slots, and each triggering slot is recorded as an event.
- **Cheapest-window scheduling.** Give an appliance a duration, power and an allowed time window (can cross midnight). The API returns the cheapest contiguous run and its estimated cost. Windows are built from Vienna local time, so DST days (23 h / 25 h) are handled correctly.

## Quickstart

```bash
cd energy-tarrif
docker compose up --build
```

- App: http://localhost:8080 (click **Try demo** to log in as the seeded demo user)
- API / Swagger: http://localhost:3000/api/docs

The compose file is **DEV ONLY**: `JWT_SECRET` defaults to `change-me-in-production` and the Postgres credentials are `postgres/postgres`. Override `JWT_SECRET` (and use real credentials) for anything else. The API logs a warning when the default secret is in use.

The demo user is `demo@energy.local`. "Try demo" (`POST /api/auth/demo`) needs no password. The seed gives the user a random password unless `DEMO_PASSWORD` is set, so password login for the demo user only works when you set it.

## Local development (no Docker)

Requires Node 26 (as used in CI). The dev database is an embedded Postgres, so no install is needed.

```bash
cd energy-tarrif
npm ci
cp .env.example services/energy-prices/.env   # run the API from services/energy-prices so it is picked up; DATABASE_URL targets the embedded Postgres on :54329

npm run db:dev -w services/energy-prices      # terminal 1: starts Postgres, migrates, seeds
npm run build -w services/energy-prices
npm run start -w services/energy-prices       # terminal 2 (npm -w runs in that dir): API on :3000 (ingests on startup)
npm start -w app                              # terminal 3: Angular on :4200, proxies /api to :3000
```

Environment (see `.env.example`): `DATABASE_URL`, `JWT_SECRET`, `JWT_EXPIRES_IN` (default `1d`), `SMARTENERGY_URL`, `INGEST_ON_START` (set `false` to skip the startup fetch), `PORT` (default 3000), optional `DEMO_PASSWORD`. Vercel-only: `DIRECT_DATABASE_URL`, `CRON_SECRET`, `LAZY_INGEST` (see [Deploy to Vercel](#deploy-to-vercel)).

## Architecture

```mermaid
flowchart LR
    SE[smartENERGY API] -->|fetch| ING[Ingestion<br/>cron + on startup]
    ING -->|upsert slots,<br/>record run| DB[(Postgres)]
    ING -->|after each run| AL[Alert evaluation]
    AL -->|alert events| DB
    DB --> API[NestJS REST API<br/>JWT, Swagger]
    API --> WEB[Angular app]
    WEB -->|alerts, appliances,<br/>history| API
```

Monorepo (npm workspaces):

| Path | Contents |
| --- | --- |
| `services/energy-prices` | NestJS API, Prisma, ingestion, alerts, scheduling |
| `app` | Angular UI (dashboard, alerts, appliances, history), served by nginx in Docker |
| `packages/shared-types` | DTO types shared by API and UI |

## API overview

Prefix `/api`. Everything except health, prices and auth login/register/demo requires a Bearer JWT. Full schema in Swagger.

| Endpoint | Purpose |
| --- | --- |
| `GET /health` | Liveness |
| `POST /auth/register`, `/auth/login`, `/auth/demo`; `GET /auth/me` | Authentication |
| `GET /prices`, `/prices/today`, `/prices/stats` | Stored slots, today's slots, aggregated history |
| `POST /ingestion/run`, `GET /ingestion/runs` | Trigger a fetch, list past runs (JWT) |
| `GET/POST /alerts`, `GET/PATCH/DELETE /alerts/:id`, `GET /alerts/events` | Alert CRUD and triggered events |
| `GET/POST /appliances`, `GET/PATCH/DELETE /appliances/:id` | Appliance CRUD |
| `GET /appliances/:id/recommendation?date=YYYY-MM-DD` | Cheapest window (`date` defaults to today in Vienna) |

Recommendation errors: `404 Appliance not found`, `409 Prices not yet available for <date>`, `400` for invalid input (including a duration longer than the allowed window).

## Deploy to Vercel

One Vercel project serves both parts: the Angular build as static files, and the whole Nest API as one function (`api/index.js`, which loads the compiled `services/energy-prices/dist/serverless.js`). `vercel.json` rewrites every `/api/*` request to that function and every other path to `index.html`, so deep links like `/appliances` work after a refresh.

1. Create a Vercel project from this repository and set the root directory to `energy-tarrif`.
2. Add **Neon** Postgres from the Vercel Marketplace (pick an EU region). Map its pooled URL to `DATABASE_URL` and its direct (non-pooled) URL to `DIRECT_DATABASE_URL`. Migrations use the direct URL.
3. Set the environment variables:

   | Variable | Value |
   | --- | --- |
   | `JWT_SECRET` | `openssl rand -hex 32` (production refuses the default and anything under 32 chars) |
   | `JWT_EXPIRES_IN` | e.g. `1d` |
   | `SMARTENERGY_URL` | `https://apis.smartenergy.at/market/v1/price` |
   | `CRON_SECRET` | `openssl rand -hex 32` |
   | `INGEST_ON_START` | `false` |
   | `LAZY_INGEST` | `true` |
   | `DEMO_PASSWORD` | optional |

4. Deploy. The build (`npm run vercel-build`) migrates and seeds the database, then builds the API and the app.

**Price ingestion on Vercel.** In-process cron is off when `VERCEL` is set. Vercel Cron calls `GET /api/ingestion/cron` with `Authorization: Bearer $CRON_SECRET` (401 on a wrong secret, 503 if `CRON_SECRET` is unset). Cron schedules are in UTC: `30 16 * * *` is 17:30 in winter (CET) and 18:30 in summer (CEST), and `0 20 * * *` is 21:00 / 22:00. Both times land after day-ahead publication in either season. On plans that allow only one daily cron, lazy ingestion fills the gap: from 17:30 Vienna, a request for today's prices or a recommendation fetches tomorrow's prices if they are missing, at most once per 15 minutes (failed runs count too).

## Design notes

- **History is built locally.** The upstream API has no history endpoint. Slots are upserted by start time, so re-ingesting is idempotent. Raw price data is never writable through the API.
- **Time zones.** Timestamps are stored as UTC `timestamptz`. All day and time-of-day logic (today, allowed windows, daily stats) uses `Europe/Vienna` via Luxon, so DST changes shift the UTC boundaries correctly.
- **Prices** are ct/kWh including 20% VAT, stored as returned (`Decimal(8,3)`). The UI labels them "incl. VAT".
- **Ingestion runs** are recorded as `RUNNING`, then `SUCCESS` or `FAILED` with the error. A failed fetch (upstream down, non-JSON, wrong shape, empty data) leaves existing prices untouched and the service keeps serving. Schedule: 17:15, 18:30 and 21:00 Vienna time (when next-day prices appear), plus once on startup.
- **Alerts evaluate immediately on create** (and after every ingestion), against stored slots from now onward. Because tomorrow's prices are often already stored, a new alert shows matching events right away instead of waiting for the next run. Past slots never trigger.
- **Ownership.** Every user-owned query is scoped by `userId`. Another user's alert or appliance returns 404.
- **Tomorrow's recommendation** returns 409 until prices are published (roughly 17:00 Vienna).

## Testing

```bash
npm run lint
npm test            # unit tests (API with Vitest, Angular app)
npm run test:e2e    # API e2e against a real Postgres (embedded-postgres)
npm run build
```

The e2e suite needs no Docker: it starts an embedded Postgres, applies the Prisma migrations and drives the API over HTTP. GitHub Actions (`.github/workflows/energy-tariff-ci.yml`) runs lint, unit tests, e2e and build, then `docker compose build`.
