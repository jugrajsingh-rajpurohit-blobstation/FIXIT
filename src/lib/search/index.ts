import { googlePseProvider } from '@/lib/search/google';
import { tavilyProvider } from '@/lib/search/tavily';
import { serperProvider } from '@/lib/search/serper';
import { duckDuckGoProvider } from '@/lib/search/ddg';
import { getCachedSearch, setCachedSearch } from '@/lib/search/cache';
import { consumeQuota, hasRemainingQuota } from '@/lib/search/quotaGuard';
import type { SearchProvider, SearchResultItem } from '@/lib/search/types';

export type SearchPurpose = 'manual_finder' | 'troubleshooting';

const PROVIDER_ORDER: Record<SearchPurpose, SearchProvider[]> = {
  // Manual Finder prefers Google PSE -> Tavily -> Serper -> DuckDuckGo
  manual_finder: [
    googlePseProvider,
    tavilyProvider,
    serperProvider,
    duckDuckGoProvider,
  ],
  // Troubleshooting prefers Tavily (pre-extracted clean snippets) -> Google PSE -> Serper -> DDG
  troubleshooting: [
    tavilyProvider,
    googlePseProvider,
    serperProvider,
    duckDuckGoProvider,
  ],
};

export async function runSearchChain(params: {
  query: string;
  purpose: SearchPurpose;
  ttlHours: number;
  maxResults?: number;
  userId?: string;
}): Promise<{ results: SearchResultItem[]; providerUsed: string; cached: boolean }> {
  const providers = PROVIDER_ORDER[params.purpose];

  // 1. Check cache across configured providers first
  for (const p of providers) {
    const cached = await getCachedSearch<SearchResultItem[]>(
      `${params.purpose}:${p.id}`,
      params.query,
      params.ttlHours
    );
    if (cached && cached.length > 0) {
      return { results: cached, providerUsed: p.id, cached: true };
    }
  }

  // 2. Try providers in order respecting quotaGuard
  for (const provider of providers) {
    if (!provider.isConfigured()) continue;

    if (provider.id !== 'duckduckgo') {
      const hasQuota = await hasRemainingQuota(provider.id, params.userId);
      if (!hasQuota) continue;
    }

    try {
      if (provider.id !== 'duckduckgo') {
        const consumed = await consumeQuota(provider.id, 1, params.userId);
        if (!consumed.allowed) continue;
      }

      const results = await provider.search(params.query, params.maxResults ?? 6);
      if (results.length > 0) {
        await setCachedSearch(`${params.purpose}:${provider.id}`, params.query, results);
        return { results, providerUsed: provider.id, cached: false };
      }
    } catch (err) {
      console.warn(`[searchChain] Provider ${provider.id} failed:`, err);
      continue;
    }
  }

  return { results: [], providerUsed: 'none', cached: false };
}
