import { env } from '@/lib/env';
import type { SearchProvider, SearchResultItem } from '@/lib/search/types';

export const googlePseProvider: SearchProvider = {
  id: 'google_pse',
  isConfigured() {
    return Boolean(env.googlePseApiKey && env.googlePseCx);
  },
  async search(query: string, maxResults = 6): Promise<SearchResultItem[]> {
    const url = new URL('https://www.googleapis.com/customsearch/v1');
    url.searchParams.set('key', env.googlePseApiKey);
    url.searchParams.set('cx', env.googlePseCx);
    url.searchParams.set('q', query);
    url.searchParams.set('num', String(Math.min(10, maxResults)));

    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) {
      throw new Error(`Google PSE failed with ${res.status}`);
    }
    const json = (await res.json()) as {
      items?: Array<{ title?: string; link?: string; snippet?: string }>;
    };

    return (json.items ?? [])
      .filter((item) => item.link)
      .map((item) => ({
        title: item.title ?? item.link ?? 'Result',
        url: item.link!,
        snippet: item.snippet ?? '',
        provider: 'google_pse',
      }));
  },
};
