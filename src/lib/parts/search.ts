import crypto from 'node:crypto';
import { createAdminClient } from '@/lib/supabase/admin';
import { env, hasSupabaseAdminConfig } from '@/lib/env';
import { consumeQuota, hasRemainingQuota } from '@/lib/search/quotaGuard';
import type { PartOffer } from '@/types/database';

export interface PartsSearchResponse {
  query: string;
  partName: string;
  partNumber: string | null;
  offers: PartOffer[];
  deepLinks: Array<{ store: string; url: string }>;
  cached: boolean;
}

const PART_CACHE_TTL_MS = 24 * 3600 * 1000;
const memoryPartsCache = new Map<string, { offers: PartOffer[]; fetchedAt: number }>();

let cachedEbayToken: { token: string; expiresAt: number } | null = null;

export function buildOutboundDeepLinks(query: string) {
  const q = encodeURIComponent(query.trim());
  return [
    { store: 'Amazon', url: `https://www.amazon.com/s?k=${q}` },
    { store: 'eBay', url: `https://www.ebay.com/sch/i.html?_nkw=${q}` },
    { store: 'Home Depot', url: `https://www.homedepot.com/s/${q}` },
    { store: 'Walmart', url: `https://www.walmart.com/search?q=${q}` },
    { store: 'RepairClinic', url: `https://www.repairclinic.com/Shop-For-Parts?query=${q}` },
  ];
}

async function getEbayAccessToken(): Promise<string | null> {
  if (!env.ebayClientId || !env.ebayClientSecret) return null;
  if (cachedEbayToken && cachedEbayToken.expiresAt > Date.now() + 60_000) {
    return cachedEbayToken.token;
  }

  try {
    const basic = Buffer.from(`${env.ebayClientId}:${env.ebayClientSecret}`).toString(
      'base64'
    );
    const res = await fetch('https://api.ebay.com/identity/v1/oauth2/token', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basic}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials&scope=https%3A%2F%2Fapi.ebay.com%2Foauth%2Fapi_scope',
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) return null;
    const json = (await res.json()) as {
      access_token?: string;
      expires_in?: number;
    };
    if (!json.access_token) return null;

    cachedEbayToken = {
      token: json.access_token,
      expiresAt: Date.now() + (json.expires_in ?? 7200) * 1000,
    };
    return cachedEbayToken.token;
  } catch {
    return null;
  }
}

async function searchEbayParts(
  query: string,
  userId?: string
): Promise<PartOffer[]> {
  if (!env.ebayClientId || !env.ebayClientSecret) return [];
  if (!(await hasRemainingQuota('ebay', userId))) return [];

  const token = await getEbayAccessToken();
  if (!token) return [];

  const consumed = await consumeQuota('ebay', 1, userId);
  if (!consumed.allowed) return [];

  try {
    const url = new URL('https://api.ebay.com/buy/browse/v1/item_summary/search');
    url.searchParams.set('q', query);
    url.searchParams.set('limit', '6');

    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        'X-EBAY-C-MARKETPLACE-ID': 'EBAY_US',
      },
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) return [];
    const json = (await res.json()) as {
      itemSummaries?: Array<{
        title?: string;
        price?: { value?: string; currency?: string };
        itemWebUrl?: string;
        image?: { imageUrl?: string };
        condition?: string;
      }>;
    };

    return (json.itemSummaries ?? [])
      .filter((item) => item.itemWebUrl)
      .map((item) => ({
        title: item.title ?? query,
        price: item.price?.value,
        currency: item.price?.currency ?? 'USD',
        store: 'eBay',
        url: item.itemWebUrl!,
        image_url: item.image?.imageUrl,
        condition: item.condition,
        source_api: 'ebay' as const,
      }));
  } catch {
    return [];
  }
}

async function searchSerperShopping(
  query: string,
  userId?: string
): Promise<PartOffer[]> {
  if (!env.serperApiKey) return [];
  if (!(await hasRemainingQuota('serper_shopping', userId))) return [];

  const consumed = await consumeQuota('serper_shopping', 1, userId);
  if (!consumed.allowed) return [];

  try {
    const res = await fetch('https://google.serper.dev/shopping', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-KEY': env.serperApiKey,
      },
      body: JSON.stringify({ q: query, num: 6 }),
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) return [];
    const json = (await res.json()) as {
      shopping?: Array<{
        title?: string;
        source?: string;
        price?: string;
        link?: string;
        imageUrl?: string;
      }>;
    };

    return (json.shopping ?? [])
      .filter((s) => s.link)
      .map((s) => ({
        title: s.title ?? query,
        price: s.price,
        store: s.source ?? 'Online Store',
        url: s.link!,
        image_url: s.imageUrl,
        source_api: 'serper' as const,
      }));
  } catch {
    return [];
  }
}

export async function searchPartsWithCache(params: {
  partName: string;
  partNumber?: string | null;
  brand?: string | null;
  userId?: string;
}): Promise<PartsSearchResponse> {
  const searchQuery = [params.brand, params.partNumber, params.partName]
    .filter(Boolean)
    .join(' ')
    .trim();

  const queryKey = crypto
    .createHash('sha256')
    .update(searchQuery.toLowerCase())
    .digest('hex');

  const deepLinks = buildOutboundDeepLinks(
    [params.brand, params.partNumber || params.partName].filter(Boolean).join(' ')
  );

  // 1. Check 24h cache
  if (hasSupabaseAdminConfig()) {
    const admin = createAdminClient();
    const { data: cached } = await admin
      .from('parts_cache')
      .select('offers, fetched_at')
      .eq('query_key', queryKey)
      .maybeSingle();

    if (
      cached &&
      Date.now() - new Date(cached.fetched_at).getTime() < PART_CACHE_TTL_MS
    ) {
      return {
        query: searchQuery,
        partName: params.partName,
        partNumber: params.partNumber ?? null,
        offers: (cached.offers ?? []) as PartOffer[],
        deepLinks,
        cached: true,
      };
    }
  } else {
    const hit = memoryPartsCache.get(queryKey);
    if (hit && Date.now() - hit.fetchedAt < PART_CACHE_TTL_MS) {
      return {
        query: searchQuery,
        partName: params.partName,
        partNumber: params.partNumber ?? null,
        offers: hit.offers,
        deepLinks,
        cached: true,
      };
    }
  }

  // 2. Query eBay Browse API first, then Serper Shopping if needed
  let offers = await searchEbayParts(searchQuery, params.userId);
  if (offers.length === 0) {
    offers = await searchSerperShopping(searchQuery, params.userId);
  }

  // 3. Persist cache
  if (hasSupabaseAdminConfig()) {
    const admin = createAdminClient();
    await admin.from('parts_cache').upsert(
      {
        query_key: queryKey,
        part_name: params.partName,
        part_number: params.partNumber ?? null,
        offers,
        fetched_at: new Date().toISOString(),
      },
      { onConflict: 'query_key' }
    );
  } else {
    memoryPartsCache.set(queryKey, { offers, fetchedAt: Date.now() });
  }

  return {
    query: searchQuery,
    partName: params.partName,
    partNumber: params.partNumber ?? null,
    offers,
    deepLinks,
    cached: false,
  };
}
