import { env } from '@/lib/env';
import type { SearchProvider, SearchResultItem } from '@/lib/search/types';

export const serperProvider: SearchProvider = {
  id: 'serper',
  isConfigured() {
    return Boolean(env.serperApiKey);
  },
  async search(query: string, maxResults = 8): Promise<SearchResultItem[]> {
    const res = await fetch('https://google.serper.dev/search', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-KEY': env.serperApiKey,
      },
      body: JSON.stringify({
        q: query,
        num: maxResults,
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      throw new Error(`Serper failed with ${res.status}`);
    }

    const json = (await res.json()) as {
      organic?: Array<{ title?: string; link?: string; snippet?: string }>;
    };

    return (json.organic ?? [])
      .filter((o) => o.link)
      .map((o) => ({
        title: o.title ?? o.link ?? 'Result',
        url: o.link!,
        snippet: o.snippet ?? '',
        provider: 'serper',
      }));
  },
};
