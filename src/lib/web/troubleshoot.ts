import { runSearchChain } from '@/lib/search';
import { extractWebPageMarkdown } from '@/lib/web/readability';
import { searchIFixitCatalog, fetchIFixitGuideDetail } from '@/lib/manuals/catalogs';
import type { WebContextPassage } from '@/lib/ai/agent';
import { extractDomain } from '@/lib/utils';
import { isAggregatorDomain } from '@/lib/manuals/queries';

const WEB_STOPWORDS = new Set([
  'what', 'when', 'where', 'which', 'how', 'does', 'the', 'and', 'for', 'with',
  'this', 'that', 'from', 'have', 'can', 'use', 'not', 'are',
]);

function scorePassageRelevance(text: string, query: string): number {
  const words = query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !WEB_STOPWORDS.has(w));
  if (words.length === 0) return 0;
  const lower = text.toLowerCase();
  let hits = 0;
  for (const w of words) {
    if (lower.includes(w)) hits++;
  }
  return hits / words.length;
}

function selectBestExcerpts(markdown: string, query: string, maxChars = 2600): string {
  if (markdown.length <= maxChars) return markdown;
  const blocks = markdown.split(/\n{2,}/).filter((b) => b.trim().length > 30);
  const scored = blocks.map((b, idx) => ({
    idx,
    text: b,
    score: scorePassageRelevance(b, query),
  }));
  scored.sort((a, b) => b.score - a.score);

  const chosen: Array<{ idx: number; text: string }> = [];
  let total = 0;
  for (const item of scored) {
    if (total + item.text.length > maxChars && chosen.length > 0) break;
    chosen.push({ idx: item.idx, text: item.text });
    total += item.text.length;
  }

  chosen.sort((a, b) => a.idx - b.idx);
  return chosen.map((c) => c.text).join('\n\n').slice(0, maxChars);
}

export async function retrieveWebTroubleshooting(params: {
  question: string;
  brand?: string | null;
  model?: string | null;
  category?: string | null;
  userId?: string;
}): Promise<WebContextPassage[]> {
  const devicePrefix = [params.brand, params.model, params.category]
    .filter(Boolean)
    .join(' ')
    .trim();

  const searchQuery = devicePrefix
    ? `${devicePrefix} ${params.question} repair troubleshooting`
    : `${params.question} repair troubleshooting guide`;

  const [webSearch, ifixitHits] = await Promise.all([
    runSearchChain({
      query: searchQuery,
      purpose: 'troubleshooting',
      ttlHours: 24, // 24 hours per plan
      maxResults: 5,
      userId: params.userId,
    }),
    searchIFixitCatalog(devicePrefix || params.question),
  ]);

  const passages: WebContextPassage[] = [];

  // Pull top 1-2 iFixit guides in detail if found
  const topIFixit = ifixitHits.filter((g) => g.guideId).slice(0, 2);
  await Promise.all(
    topIFixit.map(async (item) => {
      if (!item.guideId) return;
      const detail = await fetchIFixitGuideDetail(item.guideId);
      if (!detail) return;

      const text = [
        detail.summary,
        detail.tools.length > 0 ? `Tools: ${detail.tools.join(', ')}` : '',
        detail.parts.length > 0 ? `Parts: ${detail.parts.join(', ')}` : '',
        ...detail.steps
          .slice(0, 10)
          .map((s) => `Step ${s.number} (${s.title}): ${s.lines.join(' ')}`),
      ]
        .filter(Boolean)
        .join('\n')
        .slice(0, 2800);

      passages.push({
        title: detail.title,
        url: detail.url,
        domain: 'ifixit.com',
        content: text,
        sourceKind: 'ifixit',
      });
    })
  );

  // Extract top 3-4 clean web results in memory (no DB write)
  const webTargets = webSearch.results
    .filter((r) => {
      const dom = extractDomain(r.url);
      return dom && !isAggregatorDomain(dom) && !dom.includes('ifixit.com');
    })
    .slice(0, 4);

  await Promise.all(
    webTargets.map(async (item) => {
      const domain = extractDomain(item.url);
      // If Tavily already gave rich snippet, extract full page if needed, else fall back to snippet
      const extracted = await extractWebPageMarkdown(item.url, {
        maxChars: 8000,
      });
      const body = extracted
        ? selectBestExcerpts(extracted.markdown, params.question, 2200)
        : (item.rawContent || item.snippet || '').slice(0, 1800);

      if (body.trim().length >= 80) {
        passages.push({
          title: extracted?.title || item.title,
          url: item.url,
          domain,
          content: body,
          sourceKind: 'web',
        });
      }
    })
  );

  return passages.slice(0, 5);
}
