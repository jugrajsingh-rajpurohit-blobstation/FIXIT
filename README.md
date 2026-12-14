# FixIt — Product Manual & Repair Helper (Free-Tier MVP)

An AI repair & product manual assistant built on Next.js App Router, Supabase (`pgvector` + Storage + Auth), Vercel AI SDK, Google Gemini free tier, Inngest, and free internet search/repair APIs.

## Key Features

- **Sections & Device Records:** Organize products into _Home Appliances_, _Garage & Tools_, _HVAC & Fans_, _Electronics_, or custom sections. Extract brand/model/serial from nameplate photos using Gemini Vision.
- **Hybrid RAG Pipeline:** Upload PDF manuals (up to 25 MB / 400 pages) with SHA-256 deduplication, per-page extraction (`unpdf`), Gemini OCR fallback for scanned pages (`pdf-lib`), structure-aware chunking, 768-dim `gemini-embedding-001` vectors, hybrid cosine + Postgres FTS (`match_manual_chunks` RRF), and clickable page citations (`pdfjs-dist`).
- **Manual Finder Search Engine:** Search across Google PSE / Tavily / Serper / DuckDuckGo, iFixit API, Internet Archive API, and trusted manufacturer domains; verify PDFs against the device model number before importing.
- **Web Troubleshooting + Visual Solutions + Parts Finder:** Fuse manual citations with live web & iFixit repair guides, render interactive checklists, Mermaid flowcharts, animated Framer Motion SVG walkthroughs with browser `speechSynthesis`, YouTube repair videos, and eBay/Serper/outbound store links.

## Free-Tier Setup (No Credit Card Required)

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Create a Supabase project (Free Tier):**
   - Open the SQL Editor and run [`supabase/migrations/0001_manual_vectors.sql`](supabase/migrations/0001_manual_vectors.sql).
3. **Configure `.env` (or `.env.local`):**
   - Copy `.env.example` to `.env` and fill in `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `GOOGLE_GENERATIVE_AI_API_KEY`.
   - No user login/signup is required — opening `/` routes directly into the workshop!
   - Optional free keys: `TAVILY_API_KEY`, `SERPER_API_KEY`, `GOOGLE_PSE_API_KEY`, `GOOGLE_PSE_CX`, `EBAY_CLIENT_ID`, `EBAY_CLIENT_SECRET`, `YOUTUBE_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `INNGEST_EVENT_KEY`, `INNGEST_SIGNING_KEY`.
4. **Run locally:**
   ```bash
   npm run dev
   # Optional: run Inngest local dev server for background jobs
   npx inngest-cli@latest dev
   ```
5. **Run RAG Evaluation:**
   ```bash
   npm run eval:rag
   ```

## Deploying to Vercel Hobby + Supabase Free

- Push to GitHub and import into Vercel Hobby (non-commercial).
- Add your `.env.local` keys in Vercel Environment Variables and connect the Inngest Vercel integration (endpoint: `/api/inngest`).
