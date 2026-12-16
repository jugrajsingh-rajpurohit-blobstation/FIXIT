import crypto from 'node:crypto';
import { createAdminClient } from '@/lib/supabase/admin';
import { hasSupabaseAdminConfig } from '@/lib/env';

const memoryCache = new Map<string, { results: unknown; fetchedAt: number }>();

// Bump when search/fetch behavior changes so stale cached results from older
// logic are skipped (e.g. pre-PDF-filter candidate sets).
const SEARCH_CACHE_VERSION = 'v2';

export function makeCacheKey(provider: string, query: string): string {
  return crypto
    .createHash('sha256')
    .update(`${SEARCH_CACHE_VERSION}::${provider}::${query.trim().toLowerCase()}`)
    .digest('hex');
}

export async function getCachedSearch<T>(
  provider: string,
  query: string,
  ttlHours: number
): Promise<T | null> {
  const cacheKey = makeCacheKey(provider, query);
  const cutoffMs = Date.now() - ttlHours * 3600 * 1000;

  if (!hasSupabaseAdminConfig()) {
    const hit = memoryCache.get(cacheKey);
    if (hit && hit.fetchedAt >= cutoffMs) {
      return hit.results as T;
    }
    return null;
  }

  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from('search_cache')
      .select('results, fetched_at')
      .eq('cache_key', cacheKey)
      .maybeSingle();

    if (error || !data) return null;

    const fetchedAt = new Date(data.fetched_at).getTime();
    if (fetchedAt < cutoffMs) return null;

    return data.results as T;
  } catch {
    return null;
  }
}

export async function setCachedSearch<T>(
  provider: string,
  query: string,
  results: T
): Promise<void> {
  const cacheKey = makeCacheKey(provider, query);

  if (!hasSupabaseAdminConfig()) {
    memoryCache.set(cacheKey, { results, fetchedAt: Date.now() });
    return;
  }

  try {
    const admin = createAdminClient();
    await admin.from('search_cache').upsert(
      {
        cache_key: cacheKey,
        provider,
        results: results as Record<string, unknown>,
        fetched_at: new Date().toISOString(),
      },
      { onConflict: 'cache_key' }
    );
  } catch (err) {
    console.warn('Failed to write search_cache:', err);
  }
}
