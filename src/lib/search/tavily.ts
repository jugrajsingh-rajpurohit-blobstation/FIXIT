import { env } from '@/lib/env';
import type { SearchProvider, SearchResultItem } from '@/lib/search/types';

export const tavilyProvider: SearchProvider = {
  id: 'tavily',
  isConfigured() {
    return Boolean(env.tavilyApiKey);
  },
  async search(query: string, maxResults = 5): Promise<SearchResultItem[]> {
    const res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        api_key: env.tavilyApiKey,
        query,
        max_results: maxResults,
        search_depth: 'basic',
        include_raw_content: false,
        include_answer: false,
      }),
      signal: AbortSignal.timeout(10000),
    });

    if (!res.ok) {
      throw new Error(`Tavily failed with ${res.status}`);
    }

    const json = (await res.json()) as {
      results?: Array<{
        title?: string;
        url?: string;
        content?: string;
        raw_content?: string;
      }>;
    };

    return (json.results ?? [])
      .filter((r) => r.url)
      .map((r) => ({
        title: r.title ?? r.url ?? 'Result',
        url: r.url!,
        snippet: r.content ?? '',
        rawContent: r.raw_content ?? r.content,
        provider: 'tavily',
      }));
  },
};
