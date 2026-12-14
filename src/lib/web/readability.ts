import { Readability } from '@mozilla/readability';
import { JSDOM } from 'jsdom';
import TurndownService from 'turndown';

const turndown = new TurndownService({
  headingStyle: 'atx',
  codeBlockStyle: 'fenced',
});

export interface ExtractedWebPage {
  title: string;
  markdown: string;
  url: string;
  via: 'readability' | 'jina';
}

export async function extractWebPageMarkdown(
  url: string,
  maxChars = 12000
): Promise<ExtractedWebPage | null> {
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'ManualMateAI/1.0 (+https://localhost:3000)',
        Accept: 'text/html,application/xhtml+xml',
      },
      signal: AbortSignal.timeout(8000),
    });

    if (res.ok) {
      const contentType = res.headers.get('content-type') ?? '';
      if (contentType.includes('text/html') || contentType.includes('xhtml')) {
        const html = await res.text();
        const dom = new JSDOM(html, { url });
        const reader = new Readability(dom.window.document);
        const article = reader.parse();

        if (article && article.content) {
          const md = turndown.turndown(article.content).trim();
          if (md.length >= 200) {
            return {
              title: article.title || url,
              markdown: md.slice(0, maxChars),
              url,
              via: 'readability',
            };
          }
        }
      }
    }
  } catch (err) {
    console.warn(`[readability] Direct fetch failed for ${url}:`, err);
  }

  // Optional rate-limited fallback to Jina Reader when direct Readability fails on JS pages
  try {
    const jinaRes = await fetch(`https://r.jina.ai/${url}`, {
      headers: { Accept: 'text/plain' },
      signal: AbortSignal.timeout(10000),
    });
    if (jinaRes.ok) {
      const text = (await jinaRes.text()).trim();
      if (text.length >= 150) {
        return {
          title: url,
          markdown: text.slice(0, maxChars),
          url,
          via: 'jina',
        };
      }
    }
  } catch {
    // Ignore fallback failure
  }

  return null;
}
