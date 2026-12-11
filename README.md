# Energy Tariff

[![CI](https://github.com/ElenaSmeu/es-website/actions/workflows/energy-tariff-ci.yml/badge.svg)](https://github.com/ElenaSmeu/es-website/actions/workflows/energy-tariff-ci.yml)

Dashboard for Austrian dynamic electricity prices (smartENERGY, 15-minute slots). A NestJS service ingests the day-ahead prices on a schedule and stores them in Postgres. An Angular app shows today's prices, price alerts, and the cheapest time to run your appliances.

Why it is more than a proxy:

- **It builds a price history the upstream API does not keep.** smartENERGY only serves the current prices. Every ingestion run upserts the slots into Postgres, so the history page (daily min/avg/max over any range up to a year) grows over time.
- **Alerts** (price above/below a threshold) are evaluated against stored slots, and each triggering slot is recorded as an event.
- **Cheapest-window scheduling.** Give an appliance a duration, power and an allowed time window (can cross midnight). The API returns the cheapest contiguous run and its estimated cost. Windows are built from Vienna local time, so DST days (23 h / 25 h) are handled correctly.
- **Appliance manuals (optional, AI).** Upload a dishwasher or washing-machine manual (PDF). The service reads each program's energy use and duration, citing the page, and prices every program against real slots: now, at the cheapest start, and per month. You can ask the manual questions in a chat. See [Appliance manuals](#appliance-manuals-rag).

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

Environment (see `.env.example`): `DATABASE_URL`, `JWT_SECRET`, `JWT_EXPIRES_IN` (default `1d`), `SMARTENERGY_URL`, `INGEST_ON_START` (set `false` to skip the startup fetch), `PORT` (default 3000), optional `DEMO_PASSWORD`. Vercel-only: `DIRECT_DATABASE_URL`, `CRON_SECRET`, `LAZY_INGEST` (see [Deploy to Vercel](#deploy-to-vercel)). Manual RAG: `ANTHROPIC_API_KEY`, `VOYAGE_API_KEY`, `VOYAGE_MODEL`, `AI_ALLOWED_EMAILS`, `BLOB_READ_WRITE_TOKEN`, `LOCAL_FILES_DIR` (see [Appliance manuals](#appliance-manuals-rag)).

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
    WEB -->|PDF upload| FS[(Vercel Blob /<br/>local disk)]
    API -->|text + chunks| EMB[Voyage<br/>embeddings]
    EMB -->|vectors| DB
    API -->|retrieved chunks| LLM[Claude<br/>extraction + chat]
    LLM -->|programs, cited pages| API
```

Monorepo (npm workspaces):

| Path | Contents |
| --- | --- |
| `services/energy-prices` | NestJS API, Prisma, ingestion, alerts, scheduling, manual RAG (`src/manuals`) |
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
| `GET /features` | Whether the manual feature is configured and allowed for the caller, and the upload mode |
| `POST /manuals/upload-token`, `/manuals/local-upload` | Browser upload of a PDF (Blob client token, or multipart in local mode) |
| `POST /appliances/import`, `/appliances/:id/manuals`; `GET /appliances/:id/manuals` | Import a manual into a new or existing appliance; list its manuals |
| `GET /manuals/:docId/link` | Short-lived link to the PDF (append `#page=N`) |
| `GET /appliances/:id/programs`, `/programs/costs?date=`; `PATCH /programs/:programId`; `POST /programs/:programId/select` | Programs, their cost predictions, corrections, default program |
| `POST /appliances/:id/chat` | Ask the manual (server-sent events) |

Recommendation errors: `404 Appliance not found`, `409 Prices not yet available for <date>`, `400` for invalid input (including a duration longer than the allowed window).

## Appliance manuals (RAG)

Off unless `ANTHROPIC_API_KEY` and `VOYAGE_API_KEY` are both set. Even then only emails in `AI_ALLOWED_EMAILS` can import manuals or chat (the demo user never can); everyone else sees imported programs read-only. Every call is counted in the `AiUsage` table: 10 imports per user per day, 60 chat messages per user per hour, 200 AI calls per day across all users (429 above that).

How an import works (`services/energy-prices/src/manuals/`):

1. **Upload.** The browser uploads the PDF (max 20 MB, 150 pages) straight to private Vercel Blob storage (`file-store.blob.ts`), or, when `BLOB_READ_WRITE_TOKEN` is unset, to the API's local disk (`file-store.local.ts`, `LOCAL_FILES_DIR`). The API only ever gets a file key.
2. **Text.** `pdf-text.ts` extracts text per page with `unpdf`. Scanned PDFs without a text layer are rejected (no OCR).
3. **Chunks.** `chunker.ts` cuts each page into ~1200-character chunks with 200 characters of overlap, keeping the page number.
4. **Embeddings.** `voyage.embedder.ts` embeds the chunks with Voyage (`VOYAGE_MODEL`, default `voyage-4`, 1024 dims), stored as `real[]` in `ManualChunk`. No pgvector extension is needed. A manual has at most a few hundred chunks, so cosine similarity runs in the API.
5. **Retrieval.** `retrieval.ts` merges vector similarity with Postgres full-text search (GIN index) by reciprocal-rank fusion, so model numbers and table labels ("Eco 50°") are found even when embeddings miss them.
6. **Extraction.** `anthropic.llm.ts` sends the retrieved chunks to Claude with a JSON-schema structured output. `extraction.ts` checks every value: a number counts only if it cites chunk ids that were actually sent and is a non-negative number. Duplicate programs are dropped. The cited chunks become the page references shown in the UI. Missing values stay empty ("not found in manual") instead of being guessed. You can correct them, which marks the program as edited.
7. **Costs.** `program-cost.ts` and `programs.service.ts` are deterministic: a program's kWh spread evenly over its duration is priced against the stored 15-minute slots. They compute the cost now, the cheapest start in the appliance's window, and a monthly estimate (mean daily cheapest run × runs per week). The model never produces a price.
8. **Chat.** `chat.service.ts` runs Claude with two tools: `search_manual` (the retrieval above) and `estimate_cost` (the cost engine). It streams the answer over SSE. `citations.ts` drops `[p. N]` markers that don't point at a page the model actually retrieved.

Cost: an import embeds the manual once (a few cents at most for a typical manual) and makes one Claude call. Each chat message makes one to six Claude calls. The seed pre-imports a demo dishwasher manual (`prisma/demo/`) with no API calls, so the demo works without keys.

`RUN_LIVE_AI=1 npm run test:e2e -w services/energy-prices -- manuals-live` checks the real Voyage + Claude pipeline against the demo PDF (needs both keys; makes paid calls).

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
   | `ANTHROPIC_API_KEY`, `VOYAGE_API_KEY`, `AI_ALLOWED_EMAILS` | optional, enable [appliance manuals](#appliance-manuals-rag) |
   | `BLOB_READ_WRITE_TOKEN` | set automatically when you add a Vercel Blob store (needed for manual uploads on Vercel) |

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
