---
name: AI Product Manual Repair Helper
overview: Free-tier MVP of an AI repair and manual assistant. Core is a proper RAG pipeline (manual upload, parsing, vector storage, hybrid retrieval, cited answers) plus a manual-finder search engine that locates and verifies manuals on the internet from brand and model number. Built on Next.js, Supabase, and Gemini free tiers with no credit card required. Paid features (AI video, image generation) are deferred to post-MVP.
todos:
  - id: init-project-supabase
    content: Scaffold Next.js App Router (TypeScript, Tailwind, shadcn/ui), Supabase Auth, Storage bucket, and the vector migration (pgvector, manual_chunks vector(768), HNSW, GIN FTS, match_manual_chunks RRF function, RLS, api_usage and search_cache tables)
    status: pending
  - id: build-sections-devices-ui
    content: Build Sections (Home Appliances, Garage, etc.) and Devices CRUD with nameplate photo model extraction via Gemini vision
    status: pending
  - id: rag-ingestion-pipeline
    content: "Build manual ingestion RAG pipeline: upload validation and hash dedupe, unpdf per-page extraction, Gemini OCR fallback for scanned pages, structure-aware chunker, Gemini embeddings, Inngest job with status tracking"
    status: pending
  - id: rag-query-pipeline
    content: "Build query-time RAG: query condensation and rewriting, hybrid vector plus FTS retrieval with RRF, neighbor expansion, optional LLM rerank, sufficiency check, grounded structured answers with page citations, retrieval logs"
    status: pending
  - id: manual-finder-engine
    content: "Build the manual-finder search engine: query builder, multi-provider free search chain with quota guard and cache, iFixit and Internet Archive sources, candidate scoring, PDF verification against model number, user confirm and one-click import"
    status: pending
  - id: web-troubleshooting-search
    content: Add internet troubleshooting retrieval (Tavily plus fallbacks, Readability page extraction) fused with manual context and labeled as web sources
    status: pending
  - id: chat-history-records
    content: Build device workspace (chat, manuals, history, parts tabs) with persistent conversations, messages, and sources used
    status: pending
  - id: visual-solution-engine
    content: "Build free visual modes: Mermaid flowcharts, Framer Motion SVG step player with browser speech narration, cited manual page viewer via pdfjs-dist, YouTube Data API video links"
    status: pending
  - id: parts-price-aggregator
    content: "Build free parts finder: eBay Browse API, capped Serper/SerpAPI credits, 24h cache, and always-available outbound deep links to Amazon, eBay, Home Depot, Walmart search pages"
    status: pending
  - id: rag-eval-quota-deploy
    content: Add RAG evaluation script with golden questions, free-tier quota and rate-limit guards, and Vercel Hobby plus Supabase free deployment config
    status: pending
isProject: false
---

# AI Product Manual and Repair Helper: Free-Tier MVP Plan

## 1. Goals and Free-Tier Constraints

- Everything in the MVP runs on free tiers that need **no credit card**: Vercel Hobby, Supabase Free, Google Gemini API free tier (Google AI Studio), Tavily, Serper, iFixit, Internet Archive, eBay developer API, YouTube Data API, Inngest free.
- Priorities, in order:
  1. A proper **RAG pipeline** for uploaded manuals and question answering with page citations.
  2. A proper **manual-finder search engine** that finds, verifies, and imports manuals from the internet using brand and model number.
  3. Sections and device records with full history.
  4. Free visual solutions and a free parts finder.
- Deferred to post-MVP because they need paid credits: AI video generation (Veo, Kling, fal.ai), AI image generation, paid OCR (LlamaParse, Mistral OCR), OpenAI models.
- Free-tier limits are low and change. Free tiers must be treated as a design constraint: quota tracking, caching, queues, and graceful fallbacks are part of the plan, not afterthoughts. Verify current limits on each provider's pricing page before building.
- Vercel Hobby is for non-commercial use. If this becomes a product that earns money, move hosting to a paid plan.
- Free-tier Gemini prompts may be used by Google to improve products. Do not send personal data. Manuals are public documents, so this is acceptable for the MVP.

## 2. Architecture

```mermaid
flowchart TD
    User["User (Next.js UI)"] --> Api["Next.js Route Handlers + Vercel AI SDK"]
    Api --> Db["Supabase (Auth, Postgres, pgvector, Storage)"]
    Api --> Jobs["Inngest background jobs"]

    subgraph ingestion [Ingestion RAG]
        Upload["PDF upload"] --> Validate["Validate, hash, dedupe"]
        Finder["Manual Finder import"] --> Validate
        Validate --> Extract["unpdf text per page"]
        Extract --> Ocr["Gemini OCR for scanned pages"]
        Ocr --> Chunk["Structure-aware chunker"]
        Extract --> Chunk
        Chunk --> Embed["Gemini embedding 768 dims"]
        Embed --> Db
    end

    subgraph answering [Question Answering RAG]
        Question["Question + chat history"] --> Rewrite["Condense and rewrite"]
        Rewrite --> Hybrid["Hybrid search vector + FTS + RRF"]
        Rewrite --> Web["Web search Tavily + fallbacks"]
        Hybrid --> Rerank["Rerank and neighbor expansion"]
        Rerank --> Answer["Gemini grounded structured answer"]
        Web --> Answer
        Answer --> Db
    end

    Jobs --> ingestion
```

## 3. Free Services Stack

### Framework and hosting
- **Next.js 15 (App Router) + TypeScript + Tailwind + shadcn/ui**: free, open source.
- **Vercel Hobby**: free hosting, no card. Short function time limits, so long work runs in Inngest.
- **Supabase Free**: Postgres, pgvector, Auth (email and Google), Storage. Limits to design around: about 500 MB database, 1 GB file storage, free projects pause after about a week of inactivity.
- **Inngest Free**: background jobs with retries, step functions, and concurrency and throttle controls. Used for PDF ingestion and manual downloads so free API rate limits are respected.

### LLM and embeddings (all Gemini free tier, one API key)
- **Orchestration**: Vercel AI SDK (`ai`, `@ai-sdk/google`) with `generateObject` and `streamObject` and Zod schemas.
- **Answer model**: Gemini 2.5 Flash for final answers and vision (nameplate photos, scanned pages).
- **Utility model**: Gemini 2.5 Flash-Lite for query rewriting, reranking, OCR, and candidate checks. It has higher free limits and is cheaper in quota.
- **Fallback LLMs when Gemini rate-limits**: Groq free tier (Llama 3.3 70B) or OpenRouter free models, behind the same AI SDK interface via a `modelRouter`.
- **Embeddings**: `gemini-embedding-001` with `outputDimensionality = 768`, task types `RETRIEVAL_DOCUMENT` for chunks and `RETRIEVAL_QUERY` for questions. Embeddings at reduced dimensions must be L2-normalized before storing. 768 dims instead of 1536 halves vector storage so the 500 MB free database holds many more manuals.

### Manual search (finder engine providers, tried in order, all free)
- **Google Programmable Search JSON API**: about 100 queries per day free. Verify it still accepts new projects. If not, skip it.
- **Tavily**: about 1,000 searches per month free, no card.
- **Serper.dev**: one-time free credit pool (about 2,500). Reserved for manual finder and parts, with a hard cap.
- **DuckDuckGo HTML search (unofficial)**: no key, best-effort last-resort fallback only.
- **iFixit API**: free repair guides, parts, and tool lists. Guide content is CC BY-NC-SA, so keep attribution and treat commercial use as a licensing question.
- **Internet Archive advanced search API**: free, no key. Many scanned manuals.
- **Manufacturer support domains**: trusted-domain allowlist (LG, Samsung, Whirlpool, Bosch, GE, Panasonic, Havells, Usha, Crompton, and so on) used for ranking, not scraping. ManualsLib and similar aggregators are shown as link-only because of their terms.

### Web page extraction
- **`@mozilla/readability` + `jsdom`** (or `cheerio`) on the server, converted to markdown. Free, no key. Jina Reader (`r.jina.ai`) as an optional rate-limited fallback.

### PDF handling
- **`unpdf`** (serverless-friendly pdf.js wrapper) for per-page text extraction.
- **`pdf-lib`** to slice scanned pages into small PDFs that Gemini reads directly (no canvas dependency).
- **`pdfjs-dist`** in the browser to render the cited manual page next to answers.

### Visuals and extras (free)
- **Mermaid** for troubleshooting flowcharts.
- **Framer Motion + SVG** step player. Narration uses the browser `speechSynthesis` API (free, offline).
- **Recharts** for simple diagnostic charts.
- **YouTube Data API v3**: free daily quota, used to attach relevant repair video links.

### Parts finder (free)
- **eBay Browse API**: free developer account (production key needs approval).
- **Serper Shopping and SerpAPI free plan**: small capped usage, always cached.
- **Outbound deep links** (Amazon, eBay, Home Depot, Walmart, RepairClinic search URLs built from the part number): need no API, so the parts feature never breaks when quotas run out.

## 4. Data Model (Supabase Postgres)

- `sections`: `id`, `user_id`, `name`, `icon`, `description`, `created_at`
- `devices`: `id`, `section_id`, `user_id`, `name`, `brand`, `model_number`, `serial_number`, `category`, `photo_url`, `notes`, `created_at`
- `manuals`: `id`, `device_id`, `user_id`, `source_type` (`upload` | `finder_pdf` | `ifixit` | `archive_org` | `web_guide`), `title`, `source_url`, `storage_path`, `file_sha256`, `page_count`, `chunk_count`, `ocr_page_count`, `covered_models` (`text[]`), `doc_type` (`user` | `service` | `install` | `other`), `embedding_model`, `embedding_dims`, `status` (`queued` | `processing` | `ready` | `failed`), `error_message`, `created_at`
- `manual_chunks`: see section 5.1
- `manual_candidates`: `id`, `device_id`, `url`, `domain`, `title`, `snippet`, `provider`, `heuristic_score`, `verified` (`bool`), `verified_model_match` (`bool`), `verification_notes`, `status` (`found` | `verified` | `imported` | `rejected`), `created_at`
- `search_cache`: `cache_key` (hash of provider + query), `provider`, `results` (`jsonb`), `fetched_at` (7 days for manual search, 24 hours for parts and troubleshooting)
- `api_usage`: `provider`, `period` (`day` or `month` key), `count`, `limit`. Read before every external call by the quota guard.
- `conversations`: `id`, `device_id`, `user_id`, `title`, `issue_summary`, `status`, `created_at`, `updated_at`
- `messages`: `id`, `conversation_id`, `role`, `content_markdown`, `structured_solution` (`jsonb`), `sources` (`jsonb`: manual chunk ids with pages and web URLs used), `attachments` (`jsonb`), `created_at`
- `retrieval_logs`: `id`, `message_id`, `original_query`, `rewritten_queries` (`jsonb`), `chunk_ids`, `scores` (`jsonb`), `used_web` (`bool`), `latency_ms`
- `parts_cache`: `id`, `query_key`, `part_name`, `part_number`, `offers` (`jsonb`), `fetched_at`

## 5. RAG Pipeline: Manual Upload and Question Answering

### 5.1 Vector storage configuration

Original PDFs stay in Supabase Storage (`manuals` bucket). Search uses chunk rows in Postgres `pgvector`. No separate vector database.

- Extension: `vector`.
- Embedding: `gemini-embedding-001`, 768 dims, L2-normalized, cosine distance (`vector_cosine_ops`).
- Each `manuals` row stores `embedding_model` and `embedding_dims`. Changing the model later re-embeds that manual, never mixing vector spaces.
- `manual_chunks` columns:
  - `id uuid pk`, `manual_id`, `device_id` (denormalized so search filters one device without a join), `user_id`
  - `chunk_index int`, `page_start int`, `page_end int`
  - `section_path text` (for example `Troubleshooting > Drain problems`)
  - `chunk_type text` (`body` | `procedure` | `error_code` | `safety` | `spec_table`)
  - `content text`, `token_count int`, `image_refs jsonb` default `'[]'`
  - `embedding vector(768) not null`
  - `fts tsvector generated always as (to_tsvector('english', coalesce(section_path,'') || ' ' || content)) stored`
  - unique `(manual_id, chunk_index)`
- Indexes: HNSW on `embedding` with `m = 16`, `ef_construction = 64`; GIN on `fts`; B-tree on `device_id` and `manual_id`.
- Free-tier capacity estimate: each chunk is roughly 10 to 12 KB with text, vector, full-text data, and index, so the 500 MB database holds on the order of tens of thousands of chunks, which is hundreds of typical manuals. Upload cap: 25 MB and 400 pages per PDF.
- RPC `match_manual_chunks(query_embedding vector(768), query_text text, match_device_id uuid, match_count int default 20)`:
  - Semantic leg: top 30 by cosine distance for that device.
  - Keyword leg: top 30 by `ts_rank` using `websearch_to_tsquery('english', query_text)`, which handles exact error codes (`E20`) and part numbers.
  - Fuse with Reciprocal Rank Fusion (`k = 60`). Return `chunk_id`, `content`, `page_start`, `page_end`, `section_path`, `chunk_type`, `image_refs`, `rrf_score`.
  - `security invoker`. RLS policy `user_id = auth.uid()` on all manual tables.

### 5.2 Ingestion (upload to searchable)

1. **Upload and validate**: check `%PDF` magic bytes, size and page limits, compute SHA-256. If the same hash exists for this device, return the existing manual instead of re-embedding. Store the file, insert `manuals` as `queued`, send an Inngest event.
2. **Extract per page** (Inngest step): `unpdf` text for each page. A page with fewer than about 100 characters is treated as scanned or image-only.
3. **OCR fallback**: slice those pages with `pdf-lib` and send small batches to Gemini 2.5 Flash-Lite as PDF input with a prompt that returns markdown per page, keeps tables, and writes a one-line description of each figure (for example `Figure: location of the drain filter at lower front panel`). Cap OCR pages per manual in free mode (about 60) and record `ocr_page_count`. The job throttles to stay under the Gemini rate limit.
4. **Document profile**: one cheap LLM call on the first pages extracts `doc_type`, product type, and `covered_models`. Manuals often cover several model variants, and this is used to check that a manual really matches the device.
5. **Structure-aware chunking** (`src/lib/rag/chunker.ts`):
   - Detect headings (numbered sections, all-caps lines, keywords like Troubleshooting, Error codes, Maintenance) and keep a `section_path`.
   - Target about 800 tokens, 120 token overlap, split on heading and paragraph boundaries first.
   - Special handling: one chunk per error-code row or small group (`chunk_type = error_code`); keep numbered procedures together (`procedure`); tag warning and caution text as `safety`; keep spec tables intact.
   - Prefix text before embedding with `Brand | Model | Section path | Page` so each vector carries device context. The stored `content` stays clean for quoting.
   - Drop chunks under 40 characters (running headers, page numbers).
6. **Embed**: batch requests to `gemini-embedding-001` (`RETRIEVAL_DOCUMENT`) with exponential backoff and Inngest throttling for the free rate limit. Normalize vectors.
7. **Commit**: insert all chunks in one transaction, then set `manuals.status = 'ready'` with `chunk_count`. On any failure set `failed` with `error_message`. Re-upload or replace deletes old chunks first.
8. The UI shows live status (`queued`, `processing` with a page count, `ready`, `failed` with a retry button).

### 5.3 Query-time pipeline

1. **Condense**: Flash-Lite rewrites a follow-up like "and how do I reset it?" into a standalone question using recent chat turns.
2. **Analyze and expand**: one structured call extracts error codes, part numbers, and symptoms, and returns 2 to 3 query variants (symptom wording, formal manual wording, code-only).
3. **Hybrid retrieval**: embed each variant with `RETRIEVAL_QUERY` and call `match_manual_chunks` scoped to the open device. Merge variant results with RRF. Boost `error_code` and `procedure` chunks when the question includes a code or asks "how to".
4. **Neighbor expansion**: for procedure chunks, also pull the adjacent chunk (`chunk_index` plus or minus 1) so steps are not cut.
5. **Rerank** (feature-flagged): Flash-Lite scores the top 15 chunks for relevance and keeps 6. If rate-limited, fall back to RRF order.
6. **Sufficiency check**: if the best scores are weak or the manual is missing or still processing, switch to web-first mode. If the user toggles "use internet", or coverage is partial, run web retrieval in parallel (section 6.4).
7. **Grounded generation** with Gemini 2.5 Flash and a Zod schema:
   - `safety_warnings`, `diagnosis_summary` (ranked causes), `tools_required`, `steps[]` (`step_number`, `title`, `instruction`, `source`, `visual_type`, `visual_spec`), `needed_parts[]`, `confidence`, `not_in_manual` (list of gaps).
   - Every step carries `[Manual p.N]` or `[Web: domain]`.
   - Rules in the system prompt: use only provided context for specs, torque, voltage, and error meanings; if absent, say so and mark the step as web-sourced or advisory; always show safety warnings for electrical, gas, and water-supply work; suggest a professional above a risk threshold.
8. **Persist**: save the message with `sources`, and write `retrieval_logs` (queries, chunk ids, scores, latency) for debugging.

### 5.4 RAG evaluation

- `evals/golden/` holds a few sample manuals with 20 to 30 question and expected-page pairs each (error codes, how-to, spec lookups, symptom questions).
- `pnpm eval:rag` reports hit@5 (is the correct page in the retrieved chunks), citation accuracy, and "correctly said not found" rate. Run it before and after changing chunk size, embedding settings, or prompts.

## 6. Manual Finder: Internet Search Engine for Manuals

Goal: given brand and model number (typed or read from a nameplate photo), find the correct manual on the internet, verify it, and import it into the RAG pipeline.

```mermaid
flowchart TD
    Input["Brand + model (+ product type)"] --> Normalize["Normalize model and build query variants"]
    Normalize --> Cache{"search_cache hit?"}
    Cache -->|yes| Merge["Merge candidates"]
    Cache -->|no| Providers["Provider chain with quota guard"]
    Providers --> Merge
    Normalize --> Catalogs["iFixit + Internet Archive + trusted domains"]
    Catalogs --> Merge
    Merge --> Score["Heuristic scoring and dedupe"]
    Score --> Verify["Download head + verify model match"]
    Verify --> Rank["Ranked candidates with confidence"]
    Rank --> Confirm["User confirms or auto-import if high confidence"]
    Confirm --> Ingest["Ingestion RAG pipeline"]
    Rank --> NoPdf["No PDF found: extract HTML support page"]
    NoPdf --> Ingest
```

### 6.1 Query builder (`src/lib/manuals/queries.ts`)
- Normalize the model: trim, uppercase, and generate variants (strip regional suffix after `/`, strip trailing color and region letters, try with and without dashes).
- Query templates per variant:
  - `"{brand} {model}" user manual pdf`
  - `"{brand} {model}" owner's manual filetype:pdf`
  - `"{brand} {model}" service manual filetype:pdf`
  - `"{model}" installation guide pdf`
  - `site:{trusted-domain} "{model}" manual` for known manufacturer domains
- Cap queries per run (about 4 to 6) to protect free quotas.

### 6.2 Provider chain with quota guard (`src/lib/search/`)
- Common `SearchProvider` interface: `search(query) -> {title, url, snippet}[]`. Implementations: Google PSE, Tavily, Serper, DuckDuckGo fallback.
- `quotaGuard` reads `api_usage`, picks the first provider with remaining quota, increments after the call, and moves to the next on 429 or exhausted quota. Each provider has a configured daily or monthly limit with a safety margin.
- Results are cached in `search_cache` for 7 days keyed by provider and query so repeat lookups cost nothing.
- Direct catalog sources run alongside, not as a fallback: iFixit device search, Internet Archive advanced search (`mediatype:texts` plus brand and model), and a trusted-domain site search.

### 6.3 Scoring, verification, and import
- **Heuristic score** (cheap, no download): URL ends in `.pdf`; domain in trusted manufacturer list; model string appears in title, snippet, or URL; words like user, owner, operation, service; penalties for brochure, spec sheet, catalog, datasheet, and unrelated file types; dedupe by normalized URL.
- **Verification** for the top 3 to 5 candidates (`src/lib/manuals/verify.ts`):
  1. Request the file with a size limit (reject over 30 MB or non-`%PDF`), respecting robots and timeouts.
  2. Extract text of the first 2 to 3 pages and the last page with `unpdf`.
  3. Fuzzy-match the model number and brand in that text. If the model is absent, check the `covered_models` profile from the LLM call.
  4. Set `verified_model_match` and a confidence score. Store the result in `manual_candidates` with `verification_notes`.
- **Import**: show the user ranked candidates with source, page count, and confidence. Auto-import only when confidence is high and the user enabled auto-import. Importing stores the PDF in Storage (counts against the 1 GB free quota, so unconfirmed candidates are never stored) and starts the standard ingestion job.
- **No PDF found**: fall back to a support HTML page. Extract with Readability, convert to markdown, and ingest as `web_guide`. Also surface iFixit guides for the same product.
- **Compliance**: use official APIs where they exist, identify with a clear user agent, respect robots.txt, never bulk-crawl, and keep aggregator sites link-only.

### 6.4 Web search for troubleshooting (at question time)
- Providers: Tavily first, then the same fallback chain, with the same quota guard and 24-hour cache.
- Take the top 3 to 5 results, fetch and clean them with Readability, chunk in memory (no database write), embed only if needed, and pass the best passages to the answer model labeled `[Web: domain]`.
- Web context is used to fill gaps the manual does not cover (known failure modes, service bulletins), and the answer always marks which facts came from the manual and which from the web.

## 7. Core User Workflows

### A. Sections and devices
- Starter sections on signup: Home Appliances, Garage and Tools, HVAC and Fans, Electronics, plus custom sections.
- Add a device by: uploading a PDF manual; entering brand and model number (starts the Manual Finder automatically); or uploading a photo of the nameplate (Gemini vision extracts brand and model).
- Device page tabs: **Ask AI**, **Manuals** (status, source, page count, re-index), **History** (past issues and solutions), **Parts**.

### B. Hybrid answering
Follow section 5.3. Typical cases: "washing machine shows E20 and will not drain" (error-code chunk plus web fixes), "ceiling fan hums but will not spin" (model-only device with a finder-imported manual or iFixit guide).

### C. Free visual solutions
- **Step sequence**: interactive checklist with progress, safety callouts, and inline cited manual page preview.
- **Flowchart**: Mermaid diagnostic tree generated from the structured solution.
- **Motion walkthrough**: Framer Motion SVG step player with reusable action templates (unplug, unscrew, remove panel, test with multimeter, replace part) driven by `visual_spec`, with optional spoken narration through browser `speechSynthesis`.
- **Manual pages and images**: render the cited PDF page with `pdfjs-dist` so users see the manufacturer's own diagram.
- **Video links**: YouTube Data API results attached to a step or the whole repair.
- **Post-MVP** (needs paid credits, behind a feature flag): AI-generated illustrations and animation videos (Veo 3, Kling via fal.ai, Remotion renders with TTS). The `generated_visuals` table and the `visual_type` field in the schema are reserved for it, not built in the MVP.

### D. Parts finder (free)
- When a solution lists `needed_parts`, search eBay Browse API first, then capped Serper or SerpAPI Shopping for any part with an OEM number. Cache for 24 hours in `parts_cache`.
- Each part card shows image (when available), part number, compatibility note, offers with store and price, and buy links.
- Always include outbound search links to Amazon, eBay, Home Depot, Walmart, and RepairClinic built from the part number. These work with no API quota, so the feature degrades gracefully.
- Option to save a part to the device record.

## 8. Planned Project Structure

- `src/app/(dashboard)/sections/page.tsx`, `sections/[sectionId]/page.tsx`, `devices/[deviceId]/page.tsx`
- `src/app/api/manuals/upload/route.ts`: validate, hash, store, enqueue ingestion
- `src/app/api/manuals/discover/route.ts`: start a manual-finder run
- `src/app/api/manuals/candidates/[id]/import/route.ts`: confirm and import a verified candidate
- `src/app/api/chat/route.ts`: RAG query pipeline and streaming grounded answer
- `src/app/api/parts/search/route.ts`: cached free parts lookup
- `src/inngest/functions/ingest-manual.ts`: extract, OCR, chunk, embed, commit
- `src/inngest/functions/find-manual.ts`: search, score, verify candidates
- `src/lib/ai/modelRouter.ts`: Gemini primary, Groq and OpenRouter fallback
- `src/lib/ai/agent.ts`: prompts and Zod schemas for structured solutions
- `src/lib/rag/chunker.ts`, `embed.ts`, `retriever.ts`, `rewrite.ts`, `rerank.ts`
- `src/lib/pdf/extract.ts`, `ocr.ts`: `unpdf`, `pdf-lib`, Gemini OCR
- `src/lib/search/`: `SearchProvider` interface, `google.ts`, `tavily.ts`, `serper.ts`, `ddg.ts`, `quotaGuard.ts`, `cache.ts`
- `src/lib/manuals/`: `queries.ts`, `catalogs.ts` (iFixit, Internet Archive), `score.ts`, `verify.ts`
- `src/lib/web/readability.ts`: page fetch and markdown extraction
- `src/components/solutions/`: `StepSequence.tsx`, `DiagramViewer.tsx`, `AnimatedGuidePlayer.tsx`, `ManualPageViewer.tsx`, `PartsComparisonCard.tsx`
- `supabase/migrations/0001_manual_vectors.sql`: pgvector, tables, HNSW and GIN indexes, `match_manual_chunks`, RLS
- `evals/golden/` and `scripts/eval-rag.ts`

## 9. Environment Variables (all free keys)

- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
- `GOOGLE_GENERATIVE_AI_API_KEY` (Gemini chat, vision, OCR, embeddings)
- `TAVILY_API_KEY`, `SERPER_API_KEY`, optional `GOOGLE_PSE_API_KEY` and `GOOGLE_PSE_CX`
- `EBAY_CLIENT_ID`, `EBAY_CLIENT_SECRET`, `YOUTUBE_API_KEY`
- `INNGEST_EVENT_KEY`, `INNGEST_SIGNING_KEY`
- Optional fallbacks: `GROQ_API_KEY`, `OPENROUTER_API_KEY`

## 10. Free-Tier Guards

- `quotaGuard` wraps every external API (search, Gemini, eBay, YouTube) and records usage in `api_usage`.
- Per-user daily limits for finder runs and AI questions so one user cannot drain shared free quotas.
- Aggressive caching: search results (7 days), parts and web troubleshooting (24 hours), file hashes (no re-embedding).
- Inngest throttles Gemini calls and retries with backoff. Ingestion shows progress so rate-limit waits are visible, not silent failures.
- Model fallbacks (Gemini to Groq to OpenRouter) for answer generation. Embeddings have no silent fallback because mixing models would corrupt the vector space.
- Storage hygiene: never store unconfirmed finder downloads, cap upload size, allow deleting manuals (removes file and chunks).

## 11. Phased Roadmap

1. **Foundation**: Next.js scaffold, Supabase project, Auth, Storage bucket, vector migration, quota tables.
2. **Sections and devices**: CRUD plus nameplate photo extraction.
3. **RAG ingestion**: upload, validation, extraction, OCR fallback, chunker, embeddings, Inngest job with status UI.
4. **RAG question answering**: rewrite, hybrid retrieval, rerank, grounded structured answers, citations, retrieval logs, chat history persistence.
5. **Manual Finder**: query builder, provider chain, catalogs, scoring, verification, candidate review UI, import.
6. **Web troubleshooting retrieval**: Tavily plus fallbacks, Readability extraction, fused with manual context.
7. **Visual solutions**: Mermaid, SVG motion player with speech narration, cited manual page viewer, YouTube links.
8. **Parts finder**: eBay API, capped shopping APIs, cache, deep links.
9. **Evaluation and deployment**: golden-question RAG eval, quota and rate-limit tests, Vercel Hobby and Supabase free deployment.

Post-MVP upgrades (paid, optional): AI animation video and image generation, higher-quality OCR (LlamaParse or Mistral OCR), stronger embeddings or reranker, Amazon and Rainforest parts data, paid hosting for commercial use.
