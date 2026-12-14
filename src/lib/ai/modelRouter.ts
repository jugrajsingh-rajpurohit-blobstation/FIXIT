import { google } from '@ai-sdk/google';
import { createGroq } from '@ai-sdk/groq';
import { createOpenAI } from '@ai-sdk/openai';
import type { LanguageModel } from 'ai';
import { env } from '@/lib/env';

export const GEMINI_ANSWER_MODEL = 'gemini-2.5-flash';
export const GEMINI_UTILITY_MODEL = 'gemini-2.5-flash-lite';
export const GEMINI_EMBEDDING_MODEL = 'gemini-embedding-001';
export const EMBEDDING_DIMS = 768;

export type ModelRole = 'answer' | 'utility' | 'vision';

export interface CandidateModel {
  provider: 'google' | 'groq' | 'openrouter';
  modelId: string;
  model: LanguageModel;
}

export function getCandidateModels(
  role: ModelRole,
  options?: { requireVision?: boolean }
): CandidateModel[] {
  const candidates: CandidateModel[] = [];

  if (env.geminiApiKey) {
    const geminiId =
      role === 'utility' ? GEMINI_UTILITY_MODEL : GEMINI_ANSWER_MODEL;
    candidates.push({
      provider: 'google',
      modelId: geminiId,
      model: google(geminiId),
    });
  }

  // Vision tasks (nameplate photos, PDF page OCR) stay on Gemini vision unless text-only fallback is allowed
  if (!options?.requireVision) {
    if (env.groqApiKey) {
      const groqClient = createGroq({ apiKey: env.groqApiKey });
      const groqId = 'llama-3.3-70b-versatile';
      candidates.push({
        provider: 'groq',
        modelId: groqId,
        model: groqClient(groqId),
      });
    }

    if (env.openRouterApiKey) {
      const openRouterClient = createOpenAI({
        baseURL: 'https://openrouter.ai/api/v1',
        apiKey: env.openRouterApiKey,
      });
      const orId = 'meta-llama/llama-3.3-70b-instruct:free';
      candidates.push({
        provider: 'openrouter',
        modelId: orId,
        model: openRouterClient.chat(orId),
      });
    }
  }

  return candidates;
}

export function getEmbeddingModel() {
  if (!env.geminiApiKey) {
    throw new Error('GOOGLE_GENERATIVE_AI_API_KEY is required for embeddings.');
  }
  return google.embedding(GEMINI_EMBEDDING_MODEL);
}

function isRetryableProviderError(err: unknown): boolean {
  const message = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    message.includes('429') ||
    message.includes('rate limit') ||
    message.includes('quota') ||
    message.includes('resource_exhausted') ||
    message.includes('overloaded') ||
    message.includes('503')
  );
}

export async function runWithModelFallback<T>(
  role: ModelRole,
  fn: (candidate: CandidateModel) => Promise<T>,
  options?: { requireVision?: boolean }
): Promise<{ result: T; provider: string; modelId: string }> {
  const candidates = getCandidateModels(role, options);
  if (candidates.length === 0) {
    throw new Error(
      'No LLM provider configured. Set GOOGLE_GENERATIVE_AI_API_KEY in .env.local.'
    );
  }

  let lastError: unknown;
  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    try {
      const result = await fn(candidate);
      return {
        result,
        provider: candidate.provider,
        modelId: candidate.modelId,
      };
    } catch (err) {
      lastError = err;
      const hasNext = i < candidates.length - 1;
      if (hasNext && isRetryableProviderError(err)) {
        console.warn(
          `[modelRouter] ${candidate.provider}:${candidate.modelId} hit rate limit; falling back to next provider.`
        );
        continue;
      }
      if (!hasNext) break;
      // Also fall back if primary fails unexpectedly
      console.warn(`[modelRouter] ${candidate.provider}:${candidate.modelId} failed:`, err);
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('All configured AI models failed.');
}
