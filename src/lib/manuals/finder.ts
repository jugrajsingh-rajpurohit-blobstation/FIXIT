import { createAdminClient } from '@/lib/supabase/admin';
import { runSearchChain } from '@/lib/search';
import {
  buildManualSearchQueries,
  isTrustedDomain,
} from '@/lib/manuals/queries';
import {
  searchIFixitCatalog,
  searchInternetArchiveManuals,
} from '@/lib/manuals/catalogs';
import {
  scoreAndDedupeCandidates,
  type RawManualCandidate,
} from '@/lib/manuals/score';
import { verifyPdfCandidate } from '@/lib/manuals/verify';
import type { ManualCandidateRecord } from '@/types/database';

export async function runManualFinderForDevice(params: {
  deviceId: string;
  userId: string;
}): Promise<ManualCandidateRecord[]> {
  const admin = createAdminClient();
  const { data: device, error } = await admin
    .from('devices')
    .select('*')
    .eq('id', params.deviceId)
    .eq('user_id', params.userId)
    .single();

  if (error || !device) {
    throw new Error('Device not found');
  }

  const model = (device.model_number || device.name || '').trim();
  const brand = device.brand?.trim() ?? null;
  const searchQueries = buildManualSearchQueries({
    brand,
    model,
    productType: device.category,
  });

  // Run web queries + direct catalog APIs in parallel
  const catalogQuery = [brand, model].filter(Boolean).join(' ').trim();

  const [webBatches, ifixitItems, archiveItems] = await Promise.all([
    Promise.all(
      searchQueries.slice(0, 4).map((q) =>
        runSearchChain({
          query: q,
          purpose: 'manual_finder',
          ttlHours: 168, // 7 days per plan
          maxResults: 6,
          userId: params.userId,
        })
      )
    ),
    searchIFixitCatalog(catalogQuery),
    searchInternetArchiveManuals(brand, model),
  ]);

  const raw: RawManualCandidate[] = [
    ...ifixitItems.map((c) => ({
      url: c.url,
      title: c.title,
      snippet: c.snippet,
      provider: c.provider,
    })),
    ...archiveItems.map((c) => ({
      url: c.url,
      title: c.title,
      snippet: c.snippet,
      provider: c.provider,
    })),
  ];

  for (const batch of webBatches) {
    for (const r of batch.results) {
      raw.push({
        url: r.url,
        title: r.title,
        snippet: r.snippet,
        provider: r.provider,
      });
    }
  }

  const scored = scoreAndDedupeCandidates(raw, brand, model).slice(0, 12);

  // Verify top 4 non-aggregator PDF-like candidates without writing to Storage
  const toVerify = scored
    .filter(
      (c) =>
        !c.is_aggregator_link_only &&
        c.provider !== 'ifixit' &&
        (c.url.toLowerCase().includes('.pdf') || isTrustedDomain(c.domain))
    )
    .slice(0, 4);

  const verificationMap = new Map<
    string,
    Awaited<ReturnType<typeof verifyPdfCandidate>>
  >();

  await Promise.all(
    toVerify.map(async (c) => {
      const v = await verifyPdfCandidate({ url: c.url, brand, model });
      verificationMap.set(c.url, v);
    })
  );

  const rowsToUpsert = scored.map((c) => {
    const v = verificationMap.get(c.url);
    let adjustedScore = c.heuristic_score;
    if (v?.verifiedModelMatch) adjustedScore += 40;
    if (v?.isPdf) adjustedScore += 15;

    const status = v?.verified ? 'verified' : 'found';
    const notes = c.is_aggregator_link_only
      ? 'Link-only directory (aggregator terms restrict automated import — open in browser)'
      : v?.notes ??
        (c.provider === 'ifixit'
          ? 'Structured iFixit repair guide (CC BY-NC-SA)'
          : 'Unverified web candidate');

    return {
      device_id: params.deviceId,
      user_id: params.userId,
      url: c.url,
      domain: c.domain,
      title: c.title.slice(0, 220),
      snippet: c.snippet.slice(0, 500),
      provider: c.provider,
      heuristic_score: adjustedScore,
      verified: Boolean(v?.verified),
      verified_model_match: Boolean(v?.verifiedModelMatch),
      verification_notes: notes,
      page_count: v?.pageCount ?? null,
      status,
    };
  });

  if (rowsToUpsert.length > 0) {
    await admin
      .from('manual_candidates')
      .upsert(rowsToUpsert, { onConflict: 'device_id,url' });
  }

  const { data: saved } = await admin
    .from('manual_candidates')
    .select('*')
    .eq('device_id', params.deviceId)
    .eq('user_id', params.userId)
    .order('heuristic_score', { ascending: false });

  return (saved ?? []) as ManualCandidateRecord[];
}
