import { Readability } from '@mozilla/readability';
import { JSDOM } from 'jsdom';
import TurndownService from 'turndown';

const turndown = new TurndownService({
  headingStyle: 'atx',
  codeBlockStyle: 'fenced',
});

// A desktop-browser identity: many manufacturer/CDN-fronted sites reject
// requests that announce themselves as bots.
export const BROWSER_FETCH_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
    '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept:
    'text/html,application/xhtml+xml,application/xml;q=0.9,application/pdf;q=0.8,*/*;q=0.7',
  'Accept-Language': 'en-US,en;q=0.9',
};

export interface ExtractedWebPage {
  title: string;
  markdown: string;
  url: string;
  via: 'readability' | 'jina';
}

export interface ExtractWebPageOptions {
  maxChars?: number;
  /** Response bytes the caller already downloaded — skips the network fetch. */
  prefetched?: Uint8Array | null;
}

// Sniff the payload for markup instead of trusting the Content-Type header —
// plenty of sites serve HTML as text/plain or with no content type at all.
export function looksLikeHtml(bytes: Uint8Array): boolean {
  const head = new TextDecoder('utf-8').decode(bytes.slice(0, 1024));
  return /<\s*(html|head|body|!doctype|\?xml|title|meta|div|p|span|h1|a)[\s>/]/i.test(
    head
  );
}

function readabilityToMarkdown(
  content: string | Uint8Array,
  url: string,
  maxChars: number
): ExtractedWebPage | null {
  try {
    // JSDOM accepts binary data and sniffs the encoding from BOM/meta charset
    const dom = new JSDOM(
      typeof content === 'string' ? content : Buffer.from(content),
      { url }
    );
    const article = new Readability(dom.window.document).parse();
    if (!article?.content) return null;
    const md = turndown.turndown(article.content).trim();
    if (md.length < 200) return null;
    return {
      title: article.title || url,
      markdown: md.slice(0, maxChars),
      url,
      via: 'readability',
    };
  } catch {
    return null;
  }
}

export async function extractWebPageMarkdown(
  url: string,
  options: ExtractWebPageOptions = {}
): Promise<ExtractedWebPage | null> {
  const maxChars = options.maxChars ?? 12000;
  let bytes = options.prefetched ?? null;

  if (!bytes) {
    try {
      const res = await fetch(url, {
        headers: BROWSER_FETCH_HEADERS,
        signal: AbortSignal.timeout(10000),
      });
      if (res.ok) {
        bytes = new Uint8Array(await res.arrayBuffer());
      }
    } catch (err) {
      console.warn(`[readability] Direct fetch failed for ${url}:`, err);
    }
  }

  if (bytes && looksLikeHtml(bytes)) {
    const extracted = readabilityToMarkdown(bytes, url, maxChars);
    if (extracted) return extracted;
  }

  // Optional rate-limited fallback to Jina Reader when direct Readability fails on JS pages
  try {
    const jinaRes = await fetch(`https://r.jina.ai/${url}`, {
      headers: { Accept: 'text/plain' },
      signal: AbortSignal.timeout(15000),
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
