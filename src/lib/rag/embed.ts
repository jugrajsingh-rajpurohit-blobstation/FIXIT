import { embed, embedMany } from 'ai';
import { EMBEDDING_DIMS, getEmbeddingModel } from '@/lib/ai/modelRouter';
import { l2Normalize } from '@/lib/utils';
import { consumeQuota } from '@/lib/search/quotaGuard';

const EMBED_BATCH_SIZE = 20;

async function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withBackoff<T>(fn: () => Promise<T>, maxAttempts = 4): Promise<T> {
  let attempt = 0;
  let lastError: unknown;

  while (attempt < maxAttempts) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      attempt++;
      const msg = err instanceof Error ? err.message.toLowerCase() : String(err);
      const isRateLimit =
        msg.includes('429') || msg.includes('rate') || msg.includes('quota');
      if (!isRateLimit || attempt >= maxAttempts) break;
      const delayMs = 1000 * 2 ** attempt;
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
  const vectors: number[][] = [];

  for (let i = 0; i < texts.length; i += EMBED_BATCH_SIZE) {
    const batch = texts.slice(i, i + EMBED_BATCH_SIZE);
    const quota = await consumeQuota('gemini_embed', batch.length, userId);
    if (!quota.allowed) {
      throw new Error('Daily Gemini embedding quota limit reached.');
    }

    const { embeddings } = await withBackoff(() =>
      embedMany({
        model,
        values: batch,
        providerOptions: {
          google: {
            outputDimensionality: EMBEDDING_DIMS,
            taskType: 'RETRIEVAL_DOCUMENT',
          },
        },
      })
    );

    for (const vec of embeddings) {
      vectors.push(l2Normalize(vec));
    }

    // Gentle pacing for free-tier RPM
    if (i + EMBED_BATCH_SIZE < texts.length) {
      await sleep(350);
    }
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
