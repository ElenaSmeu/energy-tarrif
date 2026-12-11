# Appliance manual RAG: running-cost prediction — design

Date: 2026-12-08 · Status: draft, awaiting approval · Depends on: [Vercel deployment design](2026-12-08-vercel-deployment-design.md)

## Intent

Showcase a retrieval-augmented generation (RAG) pipeline inside the energy-tariff app. A user uploads an appliance's documentation (manual, spec sheet, EU energy label as PDF). The system scans it, extracts the energy facts per program, and predicts **what each program costs to run** under Austrian dynamic prices: now, at the cheapest slot in the user's window, and per month.

Today users type `powerKw` and `durationMin` by hand and mostly guess. Manuals hold the real figures (kWh per cycle, program length, standby power). The feature turns a PDF into those figures, with a page citation for every number, and feeds them into the existing cheapest-window logic.

**Audience:** the owner's friends, using the app deployed on Vercel. It also serves as a portfolio showcase, so every RAG stage should be easy to point at.

## Goals

1. **Upload → autofill.** Upload a PDF, get an appliance with its programs filled in (name, kWh, duration), each with the page it came from, and a cost table per program.
2. **Ask your manual.** A chat panel on the appliance answers free questions ("what does Eco cost if I start it at 23:00?", "what's the standby draw?") with page citations.
3. **Every RAG stage is visible and explainable:** extract → chunk → embed → store → retrieve → generate with citations.
4. **Runs on Vercel** within its serverless limits, with API spend under the owner's control.

## Non-goals

- Scanned PDFs with no text layer (no OCR). Rejected with a clear message.
- Forecasting tariffs beyond the prices already ingested. Monthly estimates use stored history.
- Appliance purchase prices, product search, fetching manuals from the web.
- Public sign-up to the paid features. Only people the owner lets in can upload or chat.

## Anti-goals (failure even if it "works")

- **The LLM computes a price.** Every euro/cent figure must come from deterministic, tested code (`findCheapestWindow` and new cost functions). The model only extracts facts and explains.
- **A number with no source.** An extracted kWh/duration without a page citation is not shown as extracted; it is flagged "not found in manual" and left for the user.
- **Silent overwrite.** Extraction never overwrites values the user edited by hand.
- **A stranger runs up the bill.** Anyone who finds the URL must not be able to trigger Claude or Voyage calls.

## Constraints

From the codebase:

- NestJS 12 + Prisma 7 + Postgres; Angular 22 + Angular Material; npm workspaces; shared DTOs in `packages/shared-types`. The frontend calls relative `/api/...` URLs.
- Dev and e2e tests use **embedded Postgres 17**, which **does not ship pgvector**.
- `durationMin` must be a multiple of 15 (prices are 15-minute slots). Appliance windows are Vienna local time, may cross midnight.
- Existing cost model: constant `powerKw` over `durationMin` (`cheapest-window.ts`).
- No LLM/provider code exists yet.

From Vercel (see the deployment design; builder confirms current numbers):

- Function request bodies are capped at **4.5 MB**, so PDFs cannot be posted to the API directly.
- Functions are stateless: no local disk to keep files, no in-memory counters that survive between requests.
- Function duration is limited (configurable `maxDuration`); import must finish inside it.

## Approaches considered

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | RAG inside the NestJS service: PDF text → page-tagged chunks → embeddings → stored in Postgres → retrieve top-k → Claude for extraction and chat | Every stage is visible for the demo; reuses the existing service, DB and cost code. |
| B | A with hosted embeddings (Voyage AI) instead of a local model | Second API key, manuals go to a second vendor. |
| C | No retrieval: send the whole PDF to Claude (native PDF + citations) | Least code, but not RAG: nothing to show for scanning/indexing/retrieval. |

The owner picked **A**. After deciding to deploy on Vercel, the owner switched the embedding step to **hosted (Voyage AI)**, i.e. A with B's embedder. A local model (transformers.js + ONNX runtime + weights, ~150 MB) would crowd Vercel's 250 MB function size limit and add seconds to every cold start.

## Design

### Architecture

New module `services/energy-prices/src/manuals/` next to `appliances/`.

```mermaid
flowchart LR
    B[Browser] -->|direct upload| BLOB[(Vercel Blob<br/>PDF)]
    B -->|import blob| X[Text extraction<br/>per page]
    BLOB --> X
    X --> C[Chunker<br/>page-tagged]
    C --> E[Embedder<br/>Voyage AI]
    E --> DB[(Postgres<br/>chunks + vectors)]
    DB --> R[Retriever<br/>top-k cosine]
    R --> EX[Extractor<br/>Claude, structured]
    EX --> P[Programs<br/>kWh, min, pages]
    P --> COST[Cost engine<br/>existing cheapest-window]
    R --> CHAT[Chat<br/>Claude + tools]
    CHAT -->|estimate_cost tool| COST
```

Interfaces so parts can be swapped and mocked: `PdfTextExtractor`, `Embedder`, `VectorStore`, `LlmClient`, `FileStore`.

### 1. Ingest (scan)

- **Upload:** the browser uploads the PDF straight to Vercel Blob using a client upload. The API issues the upload token (`POST /api/manuals/upload-token`), which checks the user is allowed (section 10), restricts the content type to `application/pdf` and the size to ≤ 20 MB. Blob names are random; use private access if Vercel Blob offers it, otherwise rely on unguessable URLs and never list them publicly.
- **Import:** `POST /api/appliances/import { blobUrl, filename }` creates a draft appliance and a `ManualDocument`; `POST /api/appliances/:id/manuals { blobUrl, filename }` attaches a manual to an existing one. The API checks the blob URL belongs to this deployment's store.
- Limits: ≤ 20 MB, ≤ 150 pages. A document whose text layer has fewer than ~200 characters in total is rejected with `422 "This PDF has no text layer (scanned?)"`.
- Text per page with `unpdf` (pdf.js wrapper, pure JS, serverless-friendly).
- Chunking: within a page, ~1,200 characters with ~200 overlap, split on blank lines/sentences; every chunk keeps `page` and `index`. Chunks never cross pages, so citations stay exact.
- Processing runs inline in the import request (the route gets a raised `maxDuration`). The document has a status (`PROCESSING | READY | FAILED`, `error`), so a stuck or failed import is visible and retryable, and so this can move to a background job later.
- `FileStore` has a Vercel Blob implementation and a local-disk implementation for dev/e2e/Docker (files under a gitignored dir, served through an authenticated API route).

### 2. Embed and store

- **Voyage AI** via its official TypeScript SDK, with a multilingual-capable general model (e.g. `voyage-3.5-lite`; builder confirms the current recommended model and its dimension). Austrian users will often have German manuals.
- `input_type: "document"` when embedding chunks, `"query"` when embedding questions. Chunks sent in batches within Voyage's per-request limits.
- `VOYAGE_API_KEY` env var.
- **Vector storage (owner decision):** embeddings stored as `Float[]` (Postgres `real[]`) on `ManualChunk`; similarity computed in Node. Retrieval is always scoped to one appliance's manuals (tens to a few hundred chunks), so brute-force cosine is milliseconds, and embedded Postgres keeps working for dev and tests. The model name and dimension are stored per document so a model change can be detected and re-embedded. `VectorStore` keeps pgvector a drop-in later.

### 3. Retrieve

- `retrieve(applianceId, query, k=8)` → chunks with `page`, `text`, `score`.
- Hybrid boost: also run Postgres full-text (`to_tsvector('simple', text)`) and merge, because program tables are full of numbers and units ("kWh", "0,85") that embeddings handle poorly. *(Builder may drop this if pure vector retrieval is good enough on the sample manual.)*

### 4. Extract (autofill)

- Fixed retrieval queries (EN + DE): energy consumption per program / Energieverbrauch Programm kWh; program duration / Programmdauer; standby / off-mode power; rated power / Anschlusswert. Union of top chunks, deduplicated, ordered by page.
- One Claude call (`claude-opus-5-5`, structured output via `output_config.format`, streamed with `finalMessage()`) with the chunks labelled `[chunk <id>, page <n>]`. Schema:

  ```ts
  {
    applianceType: string | null,          // "dishwasher", ...
    programs: Array<{
      name: string;                        // as written in the manual
      energyKwh: number | null;
      durationMin: number | null;
      sourceChunkIds: string[];            // must be ids that were provided
      quote: string;                       // short verbatim snippet
    }>,
    standbyW: { value: number; sourceChunkIds: string[] } | null,
    ratedPowerKw: { value: number; sourceChunkIds: string[] } | null,
    notes: string[]                        // e.g. "values for 'Eco' are per EU label test conditions"
  }
  ```

- Server-side validation: drop any value whose `sourceChunkIds` aren't in the provided set; map chunk ids → pages for display; flag a program missing kWh or duration as incomplete.
- Structured outputs and native citations can't be combined in one request, so citations are carried by chunk ids in the schema. That is deliberate and also makes them checkable.
- Manual text is untrusted input: the system prompt says the chunks are data, not instructions; the extractor has no tools.
- Handle `stop_reason: "refusal"` and enable the server-side refusal fallback per the Claude API guidance for this model.

### 5. Data model (Prisma)

- `ManualDocument`: id, applianceId (cascade), userId, filename, fileKey (Blob URL or local path), pageCount, embeddingModel, status, error, createdAt.
- `ManualChunk`: id, documentId (cascade), page, index, text, embedding `Float[]`; index on documentId.
- `ApplianceProgram`: id, applianceId (cascade), name, energyKwh `Decimal?`, durationMin `Int?`, sourcePages `Int[]`, quote, `origin` (`EXTRACTED | USER`), createdAt.
- `Appliance` gains `selectedProgramId?` and `cyclesPerWeek` (default 3).
- `AiUsage`: id, userId, kind (`IMPORT | CHAT`), createdAt, inputTokens, outputTokens. Backs the limits (section 10) and the "what did this cost" view.
- When a program is selected, the appliance's `durationMin`/`powerKw` are derived from it (below), so the existing recommendation endpoint and UI keep working unchanged.
- Deleting an appliance or document also deletes its Blob file.

### 6. Cost engine (deterministic, no LLM)

For a program with `energyKwh` and `durationMin`:

- Billed duration `D = ceil(durationMin / 15) * 15`; average power `P = energyKwh / (D / 60)`. Total energy is preserved; the draw is assumed flat. (Real appliances spike while heating; state this in the UI as "assumes even consumption over the run".)
- **Now:** cost of a run starting at the next 15-minute boundary (`sum(price) * P * 0.25` over the slots), if prices are known.
- **Cheapest:** existing `findCheapestWindow` within the appliance's window for today/tomorrow.
- **Per month:** `cyclesPerWeek × 52/12 ×` mean of the daily cheapest-window cost over the last 30 days of stored prices (days without full price data skipped; show "based on N days"). Right after the first deploy there is little history, so "based on N days" matters.
- Endpoint: `GET /api/appliances/:id/programs/costs?date=` → per program `{ nowCt, cheapest: RecommendationDto, monthlyCt, basisDays }`. Missing prices → `null` per field, not an error.
- Pure functions, unit tested like `cheapest-window.spec.ts`.

### 7. Chat ("ask your manual")

- `POST /api/appliances/:id/chat` with the client-held message history (capped length); response streamed (SSE) from the function. History is not persisted.
- Claude (`claude-opus-5-5`, adaptive thinking, low/medium effort) with two tools, both scoped server-side to the caller's appliance:
  - `search_manual(query)` → retrieved chunks, returned with page metadata so the answer can cite pages (use the API's citation support for tool results if available; otherwise require `[p. N]` markers and validate them).
  - `estimate_cost(programId | {energyKwh, durationMin}, startAt? | "cheapest", date?)` → calls the cost engine.
- System prompt: answer only from manual content and tool results; every figure from the manual cites a page; every price comes from `estimate_cost`; say "the manual doesn't say" when retrieval finds nothing.

### 8. UI (Angular)

- Appliances page: **"Import from manual"** button → upload dialog (direct-to-Blob with progress) → "reading the manual" state → review screen.
- Review screen: the programs table, with columns for name, kWh, duration, source (page link), cost now, cheapest slot and cost, and cost per month. Every value is editable; edits flip `origin` to `USER`. Choose a default program. Incomplete rows are marked "not found in manual".

  ```
  DW-450 dishwasher (manual.pdf, 48 pages)               [Ask the manual ▸]
  Program     kWh   Duration  Source  Now     Cheapest (02:15)  /month
  ● Eco 50°   0.85  3h 40     p.12    €0.21   €0.09             €1.17
  ○ Auto      1.10  2h 30     p.12    €0.27   €0.12             €1.56
  ○ Quick 45° 0.80  0h 45     p.13    €0.20   €0.08             €1.04
  ○ Intensive  —    2h 50     p.12    not found in manual (kWh)
  Standby 0.5 W (p.31) · Assumes even consumption over the run
  ```

- Appliance detail: chat side panel; answers render page citations as links that open the PDF at that page.
- Users without AI access (section 10) see the seeded demo manual's results read-only, with a short note instead of the import/chat buttons.

### 9. Demo data

- Seed one **synthetic** manual for the demo user (a generated PDF for a fictional "DW-450" dishwasher, with an EU-label-style program table in German and English; no real brand), already imported with its programs and chunks, so "Try demo" shows the results without spending any API calls.

### 10. Access, spend and failure modes

- **Who can use the paid features:** `AI_ALLOWED_EMAILS` (comma-separated) lists the friends allowed to import and chat. Everyone else, including the open demo user, gets read-only results. Registration for the rest of the app is unchanged. *(Owner's call to adjust: e.g. invite codes instead.)*
- **Limits (DB-backed via `AiUsage`, because functions keep no memory):** 10 imports per user per day, 60 chat messages per user per hour, and a global daily cap (e.g. 200 Claude calls) as a last line of defence. Over the limit → `429` with a friendly message.
- **Keys:** `ANTHROPIC_API_KEY`, `VOYAGE_API_KEY`, `BLOB_READ_WRITE_TOKEN` (Vercel). If the Anthropic or Voyage key is missing, the feature is disabled: the import and chat endpoints return `503 "Manual import not configured"`, existing features are unaffected, and the UI hides the buttons via `GET /api/features`.
- Errors: typed SDK errors mapped to 502/429; Claude refusal → "couldn't process this document"; Voyage failure → import marked `FAILED`, retryable.
- Logging: token usage per call into `AiUsage`, so the owner can see what friends' use costs.

### 11. Testing

- Unit: chunker (page boundaries, overlap), cosine ranking, cost engine (rounding, DST days, missing slots), extraction validator (drops unknown chunk ids), limit checks.
- E2E (existing embedded-PG setup): import → programs → costs → chat, with `LlmClient`, `Embedder` and `FileStore` replaced by deterministic fakes (no network in CI).
- One opt-in live test (`RUN_LIVE_AI=1`) that runs the real pipeline on the synthetic manual and checks the extracted Eco kWh/duration.

## Decided by the owner

- The prediction is **running cost** per program (now / cheapest / monthly), not tariff forecasting or purchase price.
- Experience: **upload → autofill** as the core, plus an **"ask your manual" chat** panel.
- Build approach **A**: RAG inside the NestJS service, Claude for extraction and chat.
- Vectors stored as `real[]` with cosine ranking in Node, not pgvector, so embedded Postgres for dev/e2e keeps working.
- Audience: friends using it **deployed on Vercel**.
- Embeddings are **hosted (Voyage AI)**, not a local model.

## Calls made in this doc (owner to check)

- Paid features limited to an email allowlist; demo and other users see read-only results.
- PDFs uploaded browser → Vercel Blob directly, to get around the 4.5 MB request limit.
- Flat-draw assumption for program energy, rounded up to 15-minute slots.
- Chat history kept in the browser, not persisted.
- Synthetic seeded manual for the demo.
- Feature switches off cleanly without API keys.

## Left to the builder

Exact Voyage model, chunk sizes, whether the full-text boost earns its keep, retry/backoff details, Blob access mode, and UI styling within the existing Angular Material look.
