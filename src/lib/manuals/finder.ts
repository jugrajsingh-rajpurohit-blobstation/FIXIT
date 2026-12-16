import { createAdminClient } from '@/lib/supabase/admin';
import { runSearchChain } from '@/lib/search';
import {
  buildManualSearchQueries,
  buildModelVariants,
  isAggregatorDomain,
  isTrustedDomain,
} from '@/lib/manuals/queries';
import {
  searchIFixitCatalog,
  searchInternetArchiveManuals,
} from '@/lib/manuals/catalogs';
import {
  normalizeCandidateUrl,
  scoreAndDedupeCandidates,
  type RawManualCandidate,
  type ScoredManualCandidate,
} from '@/lib/manuals/score';
import {
  checkUrlServesPdf,
  verifyPdfCandidate,
} from '@/lib/manuals/verify';
import { BROWSER_FETCH_HEADERS } from '@/lib/web/readability';
import { extractDomain, normalizeModelNumber } from '@/lib/utils';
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
      searchQueries.slice(0, 5).map((q) =>
        runSearchChain({
          query: q,
          purpose: 'manual_finder',
          ttlHours: 168, // 7 days per plan
          maxResults: 8,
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

  const scored = scoreAndDedupeCandidates(raw, brand, model);

  // Strict candidate policy: only entries that can actually be imported.
  // - Direct .pdf URLs and archive.org links (already resolved to PDF files)
  // - iFixit guides (imported via their API as structured text guides)
  // - PDFs rescued from linked HTML pages (support pages that embed the
  //   real download link — the "second hop")
  // - Any non-.pdf link ONLY if a byte-level probe confirms it serves a real
  //   PDF (rescues OEM download links like /downloadFile?fileId=...)
  // Everything else (product pages, support pages, aggregators) is dropped.
  const isPdfUrl = (u: string) => /\.pdf($|[?#])/i.test(u);

  // Relevance gate: a candidate must reference the model (any generated
  // variant) in its title/snippet/URL — or prove the match via full PDF
  // verification. Stops unrelated PDFs (e.g. "LoopCafe.pdf") from ranking
  // purely for being PDFs.
  const normModels = buildModelVariants(model)
    .map(normalizeModelNumber)
    .filter(Boolean);
  const mentionsModel = (text: string): boolean => {
    if (normModels.length === 0) return true;
    const norm = normalizeModelNumber(text);
    return normModels.some((m) => norm.includes(m));
  };
  const modelRelevant = (c: { title: string; snippet: string; url: string }) =>
    mentionsModel(`${c.title} ${c.snippet} ${c.url}`);

  const directPdf = scored.filter(
    (c) => !c.is_aggregator_link_only && c.provider !== 'ifixit' && isPdfUrl(c.url)
  );
  const relevantPdf = directPdf.filter(modelRelevant);
  // .pdf URLs with no model mention get one last chance via full verification
  // (the model may only appear inside the document, not the title).
  const suspectPdf = directPdf.filter((c) => !modelRelevant(c)).slice(0, 2);

  const ifixit = scored.filter((c) => c.provider === 'ifixit');
  const htmlPages = scored
    .filter(
      (c) =>
        !c.is_aggregator_link_only &&
        c.provider !== 'ifixit' &&
        c.provider !== 'archive_org' &&
        !isPdfUrl(c.url)
    );

  // Second hop: top HTML results are usually OEM support/product pages that
  // embed the real PDF link somewhere in markup or JS blobs. Fetch the page,
  // pull every .pdf URL out of it, and probe the bytes.
  const knownUrls = new Set(scored.map((c) => c.url));
  const rescued: ScoredManualCandidate[] = [];
  const rescuedUrls = new Set<string>();

  const pageBodies = await Promise.all(
    htmlPages.slice(0, 6).map(async (page) => ({
      page,
      html: await fetchHtmlText(page.url),
    }))
  );

  for (const { page, html } of pageBodies) {
    if (!html) continue;
    const parentRelevant = mentionsModel(
      `${page.title} ${page.snippet} ${page.url}`
    );
    const links = extractPdfLinks(html, page.url);
    for (const link of links) {
      const clean = normalizeCandidateUrl(link);
      if (rescued.length >= 10 || rescuedUrls.has(clean) || knownUrls.has(clean)) {
        continue;
      }
      const domain = extractDomain(clean);
      if (!domain || isAggregatorDomain(domain)) continue;
      // The link must be about the device: either the page that links to it
      // mentions the model, or the PDF filename/URL does.
      if (!parentRelevant && !mentionsModel(clean)) continue;
      rescuedUrls.add(clean);
      let score = 60;
      if (isTrustedDomain(domain)) score += 20;
      if (mentionsModel(clean)) {
        score += 20;
      }
      rescued.push({
        url: clean,
        title: page.title,
        snippet: `Direct PDF linked from ${page.domain}`,
        provider: 'resolved_pdf',
        domain,
        heuristic_score: score,
        is_aggregator_link_only: false,
      });
    }
  }

  // Extension-less links are only candidates for the byte-probe if not
  // already covered by a rescued direct .pdf link.
  const maybePdf = htmlPages.filter(modelRelevant).slice(0, 6);

  const verificationMap = new Map<
    string,
    Awaited<ReturnType<typeof verifyPdfCandidate>>
  >();

  // Light byte-probe on rescued links + extension-less links (required to
  // survive), plus full verification on top .pdf URLs for model-match bonus.
  await Promise.all([
    Promise.all(
      [...rescued, ...maybePdf].map(async (c) => {
        const servesPdf = await checkUrlServesPdf(c.url);
        if (servesPdf) {
          verificationMap.set(c.url, {
            verified: true,
            verifiedModelMatch: false,
            pageCount: null,
            notes:
              c.provider === 'resolved_pdf'
                ? 'PDF found on linked page'
                : 'Confirmed PDF served without .pdf extension',
            isPdf: true,
          });
        }
      })
    ),
    Promise.all(
      [...relevantPdf.slice(0, 4), ...suspectPdf].map(async (c) => {
        const v = await verifyPdfCandidate({ url: c.url, brand, model });
        verificationMap.set(c.url, v);
      })
    ),
  ]);

  const verifiedRescued = rescued.filter(
    (c) => verificationMap.get(c.url)?.isPdf === true
  );
  const verifiedNonPdfLinks = maybePdf.filter(
    (c) => verificationMap.get(c.url)?.isPdf === true
  );
  const keptPdfs = relevantPdf.filter((c) => {
    const v = verificationMap.get(c.url);
    if (!v) return true;
    // Confirmed non-PDF bytes, or definitively blocked (403/404/429) — neither
    // can ever be imported, so drop them rather than showing dead links.
    if (v.verified && !v.isPdf) return false;
    if (/^HTTP 4\d\d/.test(v.notes)) return false;
    return true;
  });
  // Irrelevant .pdf URLs survive only if the document itself names the model.
  const rescuedSuspects = suspectPdf.filter(
    (c) => verificationMap.get(c.url)?.verifiedModelMatch === true
  );

  const kept = [
    ...verifiedRescued,
    ...verifiedNonPdfLinks,
    ...keptPdfs,
    ...rescuedSuspects,
    ...ifixit,
  ]
    .sort((a, b) => b.heuristic_score - a.heuristic_score)
    .slice(0, 12);

  console.info(
    `[finder] device=${params.deviceId} raw=${raw.length} scored=${scored.length} ` +
      `pdf=${relevantPdf.length}/${directPdf.length} htmlPages=${htmlPages.length} ` +
      `rescuedPdf=${verifiedRescued.length}/${rescued.length} ` +
      `probePdf=${verifiedNonPdfLinks.length}/${maybePdf.length} ` +
      `suspectOk=${rescuedSuspects.length}/${suspectPdf.length} ` +
      `ifixit=${ifixit.length} kept=${kept.length}`
  );

  const rowsToUpsert = kept.map((c) => {
    const v = verificationMap.get(c.url);
    let adjustedScore = c.heuristic_score;
    if (v?.verifiedModelMatch) adjustedScore += 40;
    if (v?.isPdf) adjustedScore += 15;

    const status = v?.verified && v.isPdf ? 'verified' : 'found';
    const notes =
      v?.notes ??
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
      verified: Boolean(v?.verified && v.isPdf),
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

  // Remove stale candidates that no longer meet the strict policy
  // (e.g. HTML pages saved by earlier runs), keeping import history.
  const keepUrls = new Set(kept.map((c) => c.url));
  const { data: existing } = await admin
    .from('manual_candidates')
    .select('id, url, status')
    .eq('device_id', params.deviceId)
    .eq('user_id', params.userId);

  const staleIds = (existing ?? [])
    .filter((r) => !keepUrls.has(r.url) && r.status !== 'rejected')
    .map((r) => r.id);

  if (staleIds.length > 0) {
    await admin.from('manual_candidates').delete().in('id', staleIds);
  }

  const { data: saved } = await admin
    .from('manual_candidates')
    .select('*')
    .eq('device_id', params.deviceId)
    .eq('user_id', params.userId)
    .order('heuristic_score', { ascending: false });

  return (saved ?? []) as ManualCandidateRecord[];
}

// Fetches an HTML page body (capped at ~1.5 MB) for second-hop PDF link
// extraction. Returns null on any failure — discovery keeps going.
async function fetchHtmlText(
  url: string,
  maxBytes = 1_500_000
): Promise<string | null> {
  try {
    const res = await fetch(url, {
      headers: BROWSER_FETCH_HEADERS,
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok || !res.body) return null;
    const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
    if (
      contentType &&
      !contentType.includes('html') &&
      !contentType.includes('text')
    ) {
      return null;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let html = '';
    let total = 0;
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      total += value.byteLength;
      html += decoder.decode(value, { stream: true });
    }
    html += decoder.decode();
    await reader.cancel().catch(() => {});
    return html;
  } catch {
    return null;
  }
}

// Pulls every .pdf URL out of a page — from href attributes AND raw absolute
// URLs embedded in scripts/JSON blobs (common on OEM download pages).
function extractPdfLinks(html: string, baseUrl: string): string[] {
  const out = new Set<string>();
  const push = (raw: string) => {
    try {
      const u = new URL(raw.replace(/&amp;/g, '&'), baseUrl);
      if (
        (u.protocol === 'http:' || u.protocol === 'https:') &&
        /\.pdf$/i.test(u.pathname)
      ) {
        u.hash = '';
        out.add(u.href);
      }
    } catch {
      // malformed URL — skip
    }
  };

  for (const m of html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)) {
    if (/\.pdf([?#]|$)/i.test(m[1])) push(m[1]);
  }
  for (const m of html.matchAll(/https?:\/\/[^\s"'<>\\]+?\.pdf/gi)) {
    push(m[0]);
  }
  return [...out];
}
