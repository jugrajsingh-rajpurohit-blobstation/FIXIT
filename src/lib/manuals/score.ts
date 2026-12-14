import { extractDomain, normalizeModelNumber } from '@/lib/utils';
import { isAggregatorDomain, isTrustedDomain } from '@/lib/manuals/queries';

export interface RawManualCandidate {
  url: string;
  title: string;
  snippet: string;
  provider: string;
}

export interface ScoredManualCandidate extends RawManualCandidate {
  domain: string;
  heuristic_score: number;
  is_aggregator_link_only: boolean;
}

export function normalizeCandidateUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    parsed.hash = '';
    return parsed.toString();
  } catch {
    return rawUrl.trim();
  }
}

export function scoreAndDedupeCandidates(
  rawCandidates: RawManualCandidate[],
  brand?: string | null,
  model?: string | null
): ScoredManualCandidate[] {
  const deduped = new Map<string, ScoredManualCandidate>();
  const normModel = normalizeModelNumber(model);
  const normBrand = brand?.trim().toLowerCase() ?? '';

  for (const item of rawCandidates) {
    const cleanUrl = normalizeCandidateUrl(item.url);
    if (!cleanUrl.startsWith('http')) continue;

    const domain = extractDomain(cleanUrl);
    if (!domain) continue;

    const lowerUrl = cleanUrl.toLowerCase();
    const haystack = `${item.title} ${item.snippet} ${cleanUrl}`.toLowerCase();
    const normHaystack = normalizeModelNumber(haystack);

    let score = 0;

    if (lowerUrl.endsWith('.pdf') || lowerUrl.includes('.pdf?')) {
      score += 40;
    } else if (item.provider === 'ifixit') {
      score += 25;
    }

    if (isTrustedDomain(domain)) {
      score += 35;
    }

    const aggregator = isAggregatorDomain(domain);
    if (aggregator) {
      score -= 10; // kept link-only per aggregator compliance rules
    }

    if (normModel && normHaystack.includes(normModel)) {
      score += 25;
    }
    if (normBrand && haystack.includes(normBrand)) {
      score += 10;
    }

    if (/\b(user|owner|operation|service|instruction)\b/i.test(haystack)) {
      score += 15;
    }
    if (/\bmanual\b/i.test(haystack)) {
      score += 10;
    }

    if (/\b(brochure|spec\s*sheet|catalog|datasheet|flyer|sell\s*sheet)\b/i.test(haystack)) {
      score -= 30;
    }

    if (/\.(docx?|xlsx?|zip|jpg|png)$/i.test(lowerUrl)) {
      score -= 40;
    }

    const existing = deduped.get(cleanUrl);
    if (!existing || score > existing.heuristic_score) {
      deduped.set(cleanUrl, {
        ...item,
        url: cleanUrl,
        domain,
        heuristic_score: score,
        is_aggregator_link_only: aggregator,
      });
    }
  }

  return Array.from(deduped.values()).sort(
    (a, b) => b.heuristic_score - a.heuristic_score
  );
}
