import * as cheerioModule from 'jsdom';
import type { SearchProvider, SearchResultItem } from '@/lib/search/types';
import { BROWSER_FETCH_HEADERS } from '@/lib/web/readability';

/**
 * Unofficial HTML fallback when all API-key search providers are exhausted or absent.
 */
export const duckDuckGoProvider: SearchProvider = {
  id: 'duckduckgo',
  isConfigured() {
    return true;
  },
  async search(query: string, maxResults = 6): Promise<SearchResultItem[]> {
    const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
    const res = await fetch(url, {
      headers: BROWSER_FETCH_HEADERS,
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      throw new Error(`DuckDuckGo HTML failed with ${res.status}`);
    }

    const html = await res.text();
    const { JSDOM } = cheerioModule;
    const dom = new JSDOM(html);
    const doc = dom.window.document;
    const nodes = Array.from(doc.querySelectorAll('.result'));
    const out: SearchResultItem[] = [];

    for (const node of nodes) {
      if (out.length >= maxResults) break;
      const anchor = node.querySelector('a.result__a') as HTMLAnchorElement | null;
      const snippetEl = node.querySelector('.result__snippet');
      if (!anchor) continue;

      let href = anchor.getAttribute('href') ?? '';
      // Unwrap DuckDuckGo uddg redirect if present
      if (href.includes('uddg=')) {
        try {
          const parsed = new URL(href, 'https://duckduckgo.com');
          const target = parsed.searchParams.get('uddg');
          if (target) href = target;
        } catch {
          // keep original href
        }
      }

      if (!href.startsWith('http')) continue;

      out.push({
        title: anchor.textContent?.trim() || href,
        url: href,
        snippet: snippetEl?.textContent?.trim() || '',
        provider: 'duckduckgo',
      });
    }

    return out;
  },
};
