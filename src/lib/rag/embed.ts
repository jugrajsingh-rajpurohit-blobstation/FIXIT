import { embed, embedMany } from 'ai';
import { EMBEDDING_DIMS, getEmbeddingModel } from '@/lib/ai/modelRouter';
import { l2Normalize } from '@/lib/utils';
import { consumeQuota } from '@/lib/search/quotaGuard';
import { estimateTokens } from '@/lib/rag/chunker';

// Gemini free tier allows ~30,000 embedding tokens per minute. Batches are
// capped well below that and paced through a rolling window so large manuals
// can never trip the TPM limit.
export const EMBED_MAX_BATCH_TOKENS = 12_000;
export const EMBED_MAX_BATCH_ITEMS = 50;
const TPM_BUDGET = 25_000;
const WINDOW_MS = 60_000;

export interface EmbeddingBatch {
  texts: string[];
  startIndex: number;
  tokens: number;
}

export function buildEmbeddingBatches(texts: string[]): EmbeddingBatch[] {
  const batches: EmbeddingBatch[] = [];
  let batchTexts: string[] = [];
  let batchTokens = 0;
  let startIndex = 0;

  const flush = () => {
    if (batchTexts.length === 0) return;
    batches.push({ texts: batchTexts, startIndex, tokens: batchTokens });
    batchTexts = [];
    batchTokens = 0;
  };

  texts.forEach((text, idx) => {
    const t = estimateTokens(text);
    if (
      batchTexts.length >= EMBED_MAX_BATCH_ITEMS ||
      (batchTexts.length > 0 && batchTokens + t > EMBED_MAX_BATCH_TOKENS)
    ) {
      flush();
      startIndex = idx;
    }
    batchTexts.push(text);
    batchTokens += t;
  });
  flush();
  return batches;
}

// Rolling window of tokens already sent. Per-invocation on serverless, so it
// paces calls within one run; spacing between runs is handled by the caller
// (e.g. Inngest step.sleep) and by honoring Retry-After on 429s.
const sentTokens: { at: number; tokens: number }[] = [];

export async function waitForEmbedBudget(tokens: number) {
  for (;;) {
    const now = Date.now();
    while (sentTokens.length && now - sentTokens[0].at >= WINDOW_MS) {
      sentTokens.shift();
    }
    const inWindow = sentTokens.reduce((sum, e) => sum + e.tokens, 0);
    if (inWindow + tokens <= TPM_BUDGET) {
      sentTokens.push({ at: now, tokens });
      return;
    }
    const wait = sentTokens[0]
      ? sentTokens[0].at + WINDOW_MS - now + 100
      : 500;
    await sleep(Math.min(wait, WINDOW_MS));
  }
}

async function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Google's 429 responses carry a retry window — honor it instead of guessing.
function retryAfterMs(err: unknown): number | null {
  const headers = (
    err as { responseHeaders?: Record<string, string> | Headers }
  )?.responseHeaders;
  const raw =
    headers instanceof Headers
      ? headers.get('retry-after')
      : (headers?.['retry-after'] ?? headers?.['Retry-After']);
  if (raw) {
    const secs = Number(raw);
    if (Number.isFinite(secs) && secs > 0) return secs * 1000 + 250;
  }
  const msg = err instanceof Error ? err.message : String(err);
  const match = /retry in ([\d.]+)\s*s/i.exec(msg);
  if (match) return Number(match[1]) * 1000 + 250;
  return null;
}

async function withBackoff<T>(fn: () => Promise<T>, maxAttempts = 6): Promise<T> {
  let attempt = 0;
  let lastError: unknown;

  while (attempt < maxAttempts) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      attempt++;
      const msg =
        err instanceof Error ? err.message.toLowerCase() : String(err);
      const isRateLimit =
        msg.includes('429') || msg.includes('rate') || msg.includes('quota');
      if (!isRateLimit || attempt >= maxAttempts) break;
      const delayMs = retryAfterMs(err) ?? Math.min(1000 * 2 ** attempt, 30_000);
      console.warn(
        `[embed] rate limited; retrying in ${Math.round(delayMs / 1000)}s`
      );
      await sleep(delayMs);
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Embedding call failed.');
}

export async function embedDocuments(
  texts: string[],
  userId?: string
): Promise<number[][]> {
  if (texts.length === 0) return [];
  const model = getEmbeddingModel();
  const vectors: number[][] = new Array(texts.length);

  for (const batch of buildEmbeddingBatches(texts)) {
    const quota = await consumeQuota('gemini_embed', batch.texts.length, userId);
    if (!quota.allowed) {
      throw new Error('Daily Gemini embedding quota limit reached.');
    }

    await waitForEmbedBudget(batch.tokens);

    const { embeddings } = await withBackoff(() =>
      embedMany({
        model,
        values: batch.texts,
        providerOptions: {
          google: {
            outputDimensionality: EMBEDDING_DIMS,
            taskType: 'RETRIEVAL_DOCUMENT',
          },
        },
      })
    );

    embeddings.forEach((vec, i) => {
      vectors[batch.startIndex + i] = l2Normalize(vec);
    });
  }

  return vectors;
}

export async function embedQuery(
  query: string,
  userId?: string
): Promise<number[]> {
  const quota = await consumeQuota('gemini_embed', 1, userId);
  if (!quota.allowed) {
    throw new Error('Daily Gemini embedding quota limit reached.');
  }

  const model = getEmbeddingModel();
  await waitForEmbedBudget(estimateTokens(query));

  const { embedding } = await withBackoff(() =>
    embed({
      model,
      value: query,
      providerOptions: {
        google: {
          outputDimensionality: EMBEDDING_DIMS,
          taskType: 'RETRIEVAL_QUERY',
        },
      },
    })
  );

  return l2Normalize(embedding);
}
