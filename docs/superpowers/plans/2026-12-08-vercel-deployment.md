# Vercel Deployment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Run the existing energy-tariff app (Angular + NestJS + Postgres) on one Vercel project, with price ingestion driven by Vercel Cron, while local dev and Docker keep working.

**Architecture:** Angular is served as static files; the compiled Nest app is exported as one Express request handler behind a single Vercel function that receives every `/api/*` request. Neon Postgres (pooled URL at runtime, direct URL for migrations). The in-process `@nestjs/schedule` crons are switched off on Vercel and replaced by a secret-protected cron endpoint plus lazy, throttled ingestion.

**Tech Stack:** NestJS 12 (Express adapter), Prisma 7 + `@prisma/adapter-pg`, Angular 22, Vercel (functions, cron), Neon Postgres, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-08-vercel-deployment-design.md`

## Global Constraints

- All paths below are relative to the monorepo root `energy-tarrif/`; API code lives in `services/energy-prices/`.
- ESM everywhere (`"type": "module"`, imports end in `.js`). Follow existing style (Prettier, oxlint).
- Times for users are Europe/Vienna; Vercel cron schedules are UTC.
- `docker compose up` and the "Local development (no Docker)" README flow must keep working unchanged.
- Production (`NODE_ENV=production`) must refuse the default `JWT_SECRET` (`change-me-in-production`) and any secret shorter than 32 characters.
- Vercel env vars: `DATABASE_URL` (pooled), `DIRECT_DATABASE_URL`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `SMARTENERGY_URL`, `CRON_SECRET`, `INGEST_ON_START=false`, `LAZY_INGEST=true`, optional `DEMO_PASSWORD`.
- Lazy ingestion throttle: at most one run started per 15 minutes; only considered from 17:30 Vienna onward.
- **Deviation from spec:** the cron endpoint is `GET /api/ingestion/cron`, not `POST`, because Vercel Cron sends GET requests.

## Review Focus

1. A request to `/api/ingestion/cron` with no or a wrong `Authorization` header, or with `CRON_SECRET` unset on the server: expect 401 / 503, never an ingestion run (Task 3 tests).
2. Many concurrent requests after 17:30 while tomorrow's prices are missing: expect at most one upstream fetch per 15 minutes, including when the last run FAILED (Task 4 tests).
3. Refreshing the browser on a deep link like `/appliances`: expect the Angular app, not a 404; an unknown `/api/nope` must return the API's JSON 404, not `index.html` (Task 6 smoke checks).
4. Cold start serving several requests at once: expect one Nest app instance per warm function instance, not one per request (Task 5 test).
5. DST change days: cron times must still land after day-ahead publication in both CET and CEST (Task 6: the UTC schedule choice is explained in the README deploy section).

---

### Task 1: Production config guard and `.env.example`

**Files:**
- Modify: `services/energy-prices/src/common/jwt-secret-warning.ts`
- Modify: `services/energy-prices/src/common/jwt-secret-warning.spec.ts`
- Modify: `services/energy-prices/src/main.ts`
- Create: `.env.example`

**Interfaces:**
- Produces: `assertJwtSecretSafe(secret: string | undefined, nodeEnv: string | undefined): void` exported from `src/common/jwt-secret-warning.ts`. Throws `Error` in production when the secret is missing, equals `DEFAULT_JWT_SECRET`, or is shorter than 32 chars; no-op otherwise. Used by `main.ts` and by `src/serverless.ts` (Task 5).

- [ ] **Step 1: Write failing tests** in `jwt-secret-warning.spec.ts`:

```ts
describe('assertJwtSecretSafe', () => {
  it('throws in production with the default secret', () => {
    expect(() => assertJwtSecretSafe(DEFAULT_JWT_SECRET, 'production')).toThrow(/JWT_SECRET/);
  });
  it('throws in production with a short secret', () => {
    expect(() => assertJwtSecretSafe('x'.repeat(31), 'production')).toThrow(/32/);
  });
  it('throws in production when unset', () => {
    expect(() => assertJwtSecretSafe(undefined, 'production')).toThrow();
  });
  it('accepts a 32+ char secret in production', () => {
    expect(() => assertJwtSecretSafe('x'.repeat(32), 'production')).not.toThrow();
  });
  it('never throws outside production', () => {
    expect(() => assertJwtSecretSafe(DEFAULT_JWT_SECRET, 'development')).not.toThrow();
    expect(() => assertJwtSecretSafe(undefined, undefined)).not.toThrow();
  });
});
```

- [ ] **Step 2: Run** `npm test -w services/energy-prices -- jwt-secret-warning` → FAIL (`assertJwtSecretSafe` not exported).
- [ ] **Step 3: Implement** `assertJwtSecretSafe`; call it in `main.ts` `bootstrap()` before `NestFactory.create` with `process.env.JWT_SECRET, process.env.NODE_ENV`. Keep `warnIfDefaultJwtSecret` as is.
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Create `.env.example`** listing every variable in Global Constraints plus `PORT`, with safe placeholder values and one comment line each. `DATABASE_URL` default targets the embedded dev DB: `postgresql://postgres:postgres@localhost:54329/energy`. `DIRECT_DATABASE_URL` commented "only needed on Vercel/Neon; falls back to DATABASE_URL".
- [ ] **Step 6: Commit** `feat(api): refuse unsafe JWT_SECRET in production; add .env.example`.

### Task 2: Migrations use the direct URL; scheduling off on Vercel

**Files:**
- Modify: `services/energy-prices/prisma.config.ts`
- Create: `services/energy-prices/src/common/runtime.ts`
- Create: `services/energy-prices/src/common/runtime.spec.ts`
- Modify: `services/energy-prices/src/app.module.ts`

**Interfaces:**
- Produces: `schedulingEnabled(env: NodeJS.ProcessEnv): boolean` — `false` when `env.VERCEL` is set (any non-empty value), else `true`.

- [ ] **Step 1: Write failing test** `runtime.spec.ts`: `schedulingEnabled({})` → `true`; `schedulingEnabled({ VERCEL: '1' })` → `false`.
- [ ] **Step 2: Run** `npm test -w services/energy-prices -- runtime` → FAIL.
- [ ] **Step 3: Implement** `schedulingEnabled`. In `app.module.ts` replace `ScheduleModule.forRoot()` with `...(schedulingEnabled(process.env) ? [ScheduleModule.forRoot()] : [])` (without the module, the `@Cron` decorators are inert). In `prisma.config.ts` set `datasource.url` to `process.env.DIRECT_DATABASE_URL ?? process.env.DATABASE_URL ?? ''`.
- [ ] **Step 4: Run** `npm test -w services/energy-prices` and `npm run test:e2e -w services/energy-prices` → all PASS (e2e still has scheduling enabled; `INGEST_ON_START=false` already set by helpers).
- [ ] **Step 5: Commit** `feat(api): disable in-process cron on Vercel; migrations prefer DIRECT_DATABASE_URL`.

### Task 3: Cron endpoint

**Files:**
- Modify: `services/energy-prices/src/ingestion/ingestion.controller.ts`
- Create: `services/energy-prices/test/ingestion-cron.e2e-spec.ts`

**Interfaces:**
- Consumes: `IngestionService.run()` (existing), `@Public()` from `src/auth/public.decorator.ts`.
- Produces: `GET /api/ingestion/cron` → `200 { status, rowsUpserted }`; `401` when the `Authorization` header is not exactly `Bearer ${CRON_SECRET}`; `503 "Cron not configured"` when `CRON_SECRET` is unset or empty. Compare with `crypto.timingSafeEqual` on equal-length buffers.

- [ ] **Step 1: Write failing e2e tests** (pattern: `test/ingestion.e2e-spec.ts`, `createTestApp`, `t.fetchPrices.mockResolvedValue(fixtureParsed())`):
  - `with CRON_SECRET='s3cret'`: no header → 401 and `fetchPrices` not called; `Bearer wrong` → 401; `Bearer s3cret` → 200 with `status: 'SUCCESS'`, `rowsUpserted > 0`.
  - `with CRON_SECRET unset` (delete it in `beforeAll` of a second `describe`, create a fresh app): `Bearer anything` → 503, `fetchPrices` not called.
  - Set/restore `process.env.CRON_SECRET` around app creation; read it through `ConfigService` at request time.
- [ ] **Step 2: Run** `npm run test:e2e -w services/energy-prices -- ingestion-cron` → FAIL (404).
- [ ] **Step 3: Implement** `@Public() @Get('cron') cron(@Headers('authorization') auth?: string)` in `IngestionController`; inject `ConfigService`.
- [ ] **Step 4: Run** the same → PASS.
- [ ] **Step 5: Commit** `feat(api): secret-protected cron endpoint for Vercel Cron`.

### Task 4: Lazy, throttled ingestion

**Files:**
- Create: `services/energy-prices/src/ingestion/freshness.service.ts`
- Create: `services/energy-prices/src/ingestion/freshness.ts` (pure decision function)
- Create: `services/energy-prices/src/ingestion/freshness.spec.ts`
- Modify: `services/energy-prices/src/ingestion/ingestion.module.ts` (provide + export `FreshnessService`)
- Modify: `services/energy-prices/src/prices/prices.module.ts`, `src/prices/prices.controller.ts` (call before `today`)
- Modify: `services/energy-prices/src/appliances/appliances.module.ts`, `src/appliances/appliances.service.ts` (call at start of `recommend`)
- Create: `services/energy-prices/test/lazy-ingest.e2e-spec.ts`

**Interfaces:**
- Produces:
  - `shouldIngest(input: { now: Date; hasTomorrow: boolean; lastRunStartedAt: Date | null }): boolean` in `freshness.ts`: true iff Vienna local time of `now` ≥ 17:30 **and** `!hasTomorrow` **and** (`lastRunStartedAt` is null or ≥ 15 min before `now`).
  - `FreshnessService.ensureFresh(): Promise<void>` — no-op unless `LAZY_INGEST === 'true'`. `hasTomorrow` = a `PricePoint` exists with `startsAt` = tomorrow 00:00 Vienna. `lastRunStartedAt` = latest `IngestionRun.startedAt` (any status). If `shouldIngest`, awaits `IngestionService.run()` (never throws). Uses `CLOCK`.
- Check for a module import cycle: `PricesModule` and `AppliancesModule` import `IngestionModule`; `IngestionModule` must not import either.

- [ ] **Step 1: Write failing unit tests** in `freshness.spec.ts` (Vienna is UTC+1 in December):
  - `now=2026-12-02T16:29Z` (17:29 Vienna), no tomorrow, no runs → `false`.
  - `now=2026-12-02T16:30Z`, no tomorrow, no runs → `true`.
  - same, `hasTomorrow: true` → `false`.
  - same, last run `16:20Z` → `false`; last run `16:15Z` → `true`.
  - summer: `now=2026-07-02T15:30Z` (17:30 CEST) → `true`; `15:29Z` → `false`.
- [ ] **Step 2: Run** `npm test -w services/energy-prices -- freshness` → FAIL.
- [ ] **Step 3: Implement** `shouldIngest` (luxon, zone `Europe/Vienna`) and `FreshnessService`; wire the calls.
- [ ] **Step 4: Write failing e2e tests** `lazy-ingest.e2e-spec.ts` with `process.env.LAZY_INGEST='true'`, clock `2026-12-02T17:00:00Z`, `fetchPrices` resolving to `{ ...fixtureParsed(), points: [] }` (so tomorrow stays missing after a run), and all `PricePoint` and `IngestionRun` rows deleted before each test:
  - `GET /api/prices/today` twice in a row → `fetchPrices` called exactly once (throttle).
  - make `fetchPrices` reject; call twice → called once, and an `IngestionRun` with status `FAILED` exists (failed runs also throttle).
  - clock at `2026-12-02T09:00:00Z` → `fetchPrices` not called.
  - `LAZY_INGEST` unset (separate app) → not called.
- [ ] **Step 5: Run** `npm run test:e2e -w services/energy-prices` → all PASS (existing suites unaffected because `LAZY_INGEST` is unset there).
- [ ] **Step 6: Commit** `feat(api): lazy ingestion when tomorrow's prices are missing (throttled)`.

### Task 5: Serverless handler

**Files:**
- Create: `services/energy-prices/src/serverless.ts`
- Create: `services/energy-prices/test/serverless.e2e-spec.ts`
- Create: `api/index.js` (repo root, plain JS)
- Modify: `services/energy-prices/package.json` (add `@nestjs/platform-express` is already present; add `express` types only if the compiler asks)

**Interfaces:**
- Consumes: `configureApp(app)`, `assertJwtSecretSafe` (Task 1), `warnIfDefaultJwtSecret`.
- Produces: `src/serverless.ts` default export `handler(req: IncomingMessage, res: ServerResponse): Promise<void>`. Creates the Nest app once per process (module-level promise, so concurrent cold requests share it), `NestFactory.create(AppModule, new ExpressAdapter(expressApp))`, `configureApp`, `app.init()` (no `listen`), then delegates to the Express instance. Also export `getApp(): Promise<INestApplication>` for tests.
- `api/index.js`: `export { default } from '../services/energy-prices/dist/serverless.js';` — imports the **compiled** output because Vercel's TS bundling does not emit decorator metadata, which Nest DI requires. (Check `tsconfig.build.json` for the actual dist layout; if output lands under `dist/src/`, fix the path.)

- [ ] **Step 1: Write failing e2e test** `serverless.e2e-spec.ts`: import `handler` and `getApp` from `../src/serverless.js`; `Promise.all` of two `getApp()` calls → same instance (`toBe`); `supertest(handler)` `GET /api/health` → 200. Set `INGEST_ON_START=false` before import.
- [ ] **Step 2: Run** `npm run test:e2e -w services/energy-prices -- serverless` → FAIL.
- [ ] **Step 3: Implement** `serverless.ts` and `api/index.js`.
- [ ] **Step 4: Run** → PASS. Then `npm run build -w services/energy-prices` and confirm the dist file `api/index.js` points to exists.
- [ ] **Step 5: Commit** `feat(api): serverless request handler for Vercel`.

### Task 6: Vercel project config, build, docs

**Files:**
- Create: `vercel.json`
- Modify: `package.json` (root: add `vercel-build` script)
- Modify: `README.md` (new "Deploy to Vercel" section)

**Interfaces:**
- Consumes: `api/index.js` (Task 5), `GET /api/ingestion/cron` (Task 3).

- [ ] **Step 1: Root script** `"vercel-build": "npm run db:migrate -w services/energy-prices && npm run db:seed -w services/energy-prices && npm run build -w services/energy-prices && npm run build -w app"`.
- [ ] **Step 2: `vercel.json`** with:
  - `"buildCommand": "npm run vercel-build"`, `"outputDirectory": "app/dist/app/browser"`, `"installCommand": "npm ci"`.
  - `"functions": { "api/index.js": { "maxDuration": 60, "includeFiles": "services/energy-prices/dist/**" } }`.
  - `"rewrites"`: `{ "source": "/api/:path*", "destination": "/api" }` first, then `{ "source": "/((?!api/).*)", "destination": "/index.html" }`.
  - `"crons"`: `{ "path": "/api/ingestion/cron", "schedule": "30 16 * * *" }` and `{ "path": "/api/ingestion/cron", "schedule": "0 20 * * *" }` (16:30 UTC = 17:30 CET / 18:30 CEST; 20:00 UTC = 21:00/22:00). Lazy ingestion covers a plan that allows only one daily run.
  - Verify how the rewritten request's `req.url` arrives in the function (original `/api/...` path expected). If it arrives as `/api`, switch to a catch-all function file `api/[...path].js` instead and drop the first rewrite.
- [ ] **Step 3: Local check** with the Vercel CLI if available (`npx vercel build` then `npx vercel dev`), against the embedded dev DB: `/` serves the app, `/appliances` refresh serves the app, `/api/health` → 200, `/api/nope` → JSON 404, `/api/docs` loads (if Swagger UI assets 404, serve the JSON only at `/api/docs-json` and note it in the README).
- [ ] **Step 4: Bundle checks** from the spec: Prisma generated client included (it is compiled into `dist/generated`), `bcrypt` native binary loads in the function. If `bcrypt` fails, replace with `bcryptjs` in `auth.service.ts`, `prisma/seed.ts`, `test/e2e-helpers.ts` and rerun all tests.
- [ ] **Step 5: README** "Deploy to Vercel": create project from repo with root `energy-tarrif`, add Neon from Marketplace (EU region) and map its pooled/direct URLs to `DATABASE_URL`/`DIRECT_DATABASE_URL`, set the env vars from Global Constraints (generate `JWT_SECRET` and `CRON_SECRET` with `openssl rand -hex 32`), deploy; how cron + lazy ingestion work.
- [ ] **Step 6: Run** `npm test` and `npm run test:e2e` at the root → PASS; `npm run build` → succeeds.
- [ ] **Step 7: Commit** `chore: Vercel config, build script and deploy docs`.

### Task 7: First deploy (owner, with assistance)

Needs the owner's Vercel and Neon accounts; not automatable from here.

- [ ] Owner creates the Vercel project and Neon database, sets env vars per README.
- [ ] Deploy; then check: login, "Try demo", today's prices, history, one appliance recommendation, and trigger the cron once from the Vercel dashboard → a new row in `GET /api/ingestion/runs`.
- [ ] Record the production URL in the README.
