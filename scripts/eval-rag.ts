import fsSync from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { chunkManualPages } from "../src/lib/rag/chunker";
import {
  buildModelVariants,
  buildManualSearchQueries,
} from "../src/lib/manuals/queries";
import { scoreAndDedupeCandidates } from "../src/lib/manuals/score";

for (const envName of [".env", ".env.local"]) {
  const full = path.join(process.cwd(), envName);
  if (fsSync.existsSync(full)) {
    const rawEnv = fsSync.readFileSync(full, "utf8");
    for (const line of rawEnv.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed
        .slice(eq + 1)
        .trim()
        .replace(/^['"]|['"]$/g, "");
      if (key && !process.env[key]) {
        process.env[key] = val;
      }
    }
  }
}

interface GoldenQuestion {
  id: string;
  category: string;
  question: string;
  expected_pages: number[];
  expected_keywords: string[];
  expect_not_in_manual: boolean;
}

interface GoldenManual {
  brand: string;
  model: string;
  title: string;
  pages: string[];
  questions: GoldenQuestion[];
}

function dot(a: number[], b: number[]): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}

const STOPWORDS = new Set([
  "what",
  "when",
  "where",
  "which",
  "how",
  "does",
  "do",
  "is",
  "are",
  "the",
  "and",
  "for",
  "with",
  "this",
  "that",
  "from",
  "have",
  "can",
  "use",
  "my",
]);

function lexicalOverlap(query: string, content: string): number {
  const tokens = query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w));
  if (tokens.length === 0) return 0;
  const lower = content.toLowerCase();
  let hits = 0;
  for (const t of tokens) {
    if (lower.includes(t)) hits++;
  }
  return hits / tokens.length;
}

async function runSelfChecks() {
  const variants = buildModelVariants("WM3400CW/00");
  if (!variants.includes("WM3400CW")) {
    throw new Error(`Expected WM3400CW variant, got ${variants.join(",")}`);
  }
  const queries = buildManualSearchQueries({ brand: "LG", model: "WM3400CW" });
  if (queries.length < 3) {
    throw new Error("Expected at least 3 finder search queries");
  }
  const scored = scoreAndDedupeCandidates(
    [
      {
        url: "https://www.lg.com/us/support/manuals/WM3400CW.pdf",
        title: "LG WM3400CW Owner Manual",
        snippet: "Official user manual PDF",
        provider: "serper",
      },
      {
        url: "https://www.manualslib.com/manual/123/Lg-Wm3400cw.html",
        title: "LG WM3400CW Brochure",
        snippet: "Spec sheet",
        provider: "ddg",
      },
    ],
    "LG",
    "WM3400CW",
  );
  if (scored[0].domain !== "lg.com" || !scored[1].is_aggregator_link_only) {
    throw new Error("Candidate scorer ranking or aggregator check failed");
  }
  console.log(
    "[eval] Unit checks passed (model variants, query builder, candidate scorer).",
  );
}

async function main() {
  await runSelfChecks();

  const goldenDir = path.join(process.cwd(), "evals", "golden");
  const files = (await fs.readdir(goldenDir)).filter((f) =>
    f.endsWith(".json"),
  );
  const hasGemini = Boolean(process.env.GOOGLE_GENERATIVE_AI_API_KEY);
  const { embedDocuments, embedQuery } = hasGemini
    ? await import("../src/lib/rag/embed")
    : {
        embedDocuments: async () => [] as number[][],
        embedQuery: async () => [] as number[],
      };
  const { generateGroundedSolution } = hasGemini
    ? await import("../src/lib/ai/agent")
    : { generateGroundedSolution: null as never };

  console.log(
    `[eval] Found ${files.length} golden manual datasets. Mode: ${
      hasGemini
        ? "FULL LIVE (Embeddings + Gemini Grounded Eval)"
        : "OFFLINE LEXICAL + CHUNKER EVAL"
    }`,
  );

  let totalAnswerable = 0;
  let hitAt5 = 0;
  let totalUnanswerable = 0;
  let correctlySaidNotFound = 0;
  let citationsChecked = 0;
  let citationsAccurate = 0;

  for (const file of files) {
    const raw = await fs.readFile(path.join(goldenDir, file), "utf8");
    const dataset = JSON.parse(raw) as GoldenManual;
    const chunks = chunkManualPages(dataset.pages);

    let chunkVectors: number[][] = [];
    if (hasGemini) {
      chunkVectors = await embedDocuments(
        chunks.map(
          (c) =>
            `${dataset.brand} | ${dataset.model} | ${c.section_path}\n${c.content}`,
        ),
      );
    }

    for (const q of dataset.questions) {
      let rankedChunks = chunks.map((c, idx) => ({
        chunk: c,
        idx,
        score: lexicalOverlap(q.question, `${c.section_path} ${c.content}`),
      }));

      if (hasGemini && chunkVectors.length === chunks.length) {
        const qVec = await embedQuery(q.question);
        rankedChunks = chunks.map((c, idx) => {
          const vecSim = dot(qVec, chunkVectors[idx]);
          const lex = lexicalOverlap(q.question, c.content);
          return {
            chunk: c,
            idx,
            score: vecSim * 0.7 + lex * 0.3,
          };
        });
      }

      rankedChunks.sort((a, b) => b.score - a.score);
      const top5 = rankedChunks.slice(0, 5).map((r) => r.chunk);

      if (!q.expect_not_in_manual) {
        totalAnswerable++;
        const hit = top5.some((c) =>
          q.expected_pages.some((p) => p >= c.page_start && p <= c.page_end),
        );
        if (hit) hitAt5++;
      } else {
        totalUnanswerable++;
      }

      if (hasGemini) {
        const { solution } = await generateGroundedSolution({
          question: q.question,
          device: {
            name: dataset.title,
            brand: dataset.brand,
            model_number: dataset.model,
          },
          manualChunks: top5.map((c, i) => ({
            chunk_id: `eval-${i}`,
            manual_id: "eval-manual",
            chunk_index: c.chunk_index,
            content: c.content,
            page_start: c.page_start,
            page_end: c.page_end,
            section_path: c.section_path,
            chunk_type: c.chunk_type,
            image_refs: c.image_refs,
            rrf_score: 0.05,
            vector_rank: i + 1,
            fts_rank: null,
          })),
          webPassages: [],
          recentTurns: [],
        });

        if (q.expect_not_in_manual) {
          if (
            solution.not_in_manual.length > 0 ||
            solution.confidence === "low"
          ) {
            correctlySaidNotFound++;
          }
        } else {
          citationsChecked++;
          const citedPages = solution.steps
            .map((s) => s.cited_page)
            .filter((p): p is number => typeof p === "number");
          for (const s of solution.steps) {
            const m = /p\.?\s*(\d+)/i.exec(s.citation ?? "");
            if (m) citedPages.push(Number.parseInt(m[1], 10));
          }
          const matchesPage = citedPages.some((p) =>
            q.expected_pages.includes(p),
          );
          if (matchesPage) {
            citationsAccurate++;
          } else {
            console.log(
              `[eval] Citation miss for ${q.id}: expected ${q.expected_pages.join(",")}, got [${citedPages.join(",")}]`,
            );
          }
        }
      } else if (q.expect_not_in_manual) {
        // Offline heuristic: low lexical overlap signals gap
        if (rankedChunks[0].score < 0.35) {
          correctlySaidNotFound++;
        }
      }
    }
  }

  console.log("--- RAG Evaluation Summary ---");
  console.log(
    `Hit@5: ${hitAt5}/${totalAnswerable} (${totalAnswerable ? Math.round((hitAt5 / totalAnswerable) * 100) : 0}%)`,
  );
  console.log(
    `Correctly Flagged Not-In-Manual: ${correctlySaidNotFound}/${totalUnanswerable} (${totalUnanswerable ? Math.round((correctlySaidNotFound / totalUnanswerable) * 100) : 0}%)`,
  );
  if (hasGemini) {
    console.log(
      `Citation Accuracy: ${citationsAccurate}/${citationsChecked} (${citationsChecked ? Math.round((citationsAccurate / citationsChecked) * 100) : 0}%)`,
    );
  } else {
    console.log(
      "Citation Accuracy: skipped in offline mode (set GOOGLE_GENERATIVE_AI_API_KEY for live generation eval).",
    );
  }
}

main().catch((err) => {
  console.error("[eval] Failed:", err);
  process.exit(1);
});
