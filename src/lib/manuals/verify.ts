import { extractText, getDocumentProxy } from 'unpdf';
import { isPdfMagicBytes } from '@/lib/pdf/extract';
import { extractDocumentProfile } from '@/lib/pdf/profile';
import { normalizeModelNumber } from '@/lib/utils';
import { BROWSER_FETCH_HEADERS } from '@/lib/web/readability';

const MAX_FINDER_PDF_BYTES = 30 * 1024 * 1024;

export interface PdfVerificationResult {
  verified: boolean;
  verifiedModelMatch: boolean;
  pageCount: number | null;
  notes: string;
  isPdf: boolean;
}

/**
 * Cheap probe: reads only the first bytes of a URL and checks for %PDF magic
 * (or a PDF content-type). Used during discovery to rescue genuine PDFs served
 * at extension-less download links without downloading whole documents.
 */
export async function checkUrlServesPdf(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, {
      headers: { ...BROWSER_FETCH_HEADERS, Range: 'bytes=0-8191' },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return false;

    const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
    if (contentType.includes('application/pdf')) {
      await res.body?.cancel().catch(() => {});
      return true;
    }
    if (contentType.includes('text/html') || !res.body) {
      await res.body?.cancel().catch(() => {});
      return false;
    }

    const reader = res.body.getReader();
    const { value } = await reader.read();
    await reader.cancel().catch(() => {});
    return value ? isPdfMagicBytes(value) : false;
  } catch {
    return false;
  }
}

export async function verifyPdfCandidate(params: {
  url: string;
  brand?: string | null;
  model?: string | null;
}): Promise<PdfVerificationResult> {
  try {
    const res = await fetch(params.url, {
      headers: BROWSER_FETCH_HEADERS,
      signal: AbortSignal.timeout(12000),
    });

    if (!res.ok) {
      return {
        verified: false,
        verifiedModelMatch: false,
        pageCount: null,
        notes: `HTTP ${res.status}`,
        isPdf: false,
      };
    }

    const contentLength = Number(res.headers.get('content-length') ?? 0);
    if (contentLength > MAX_FINDER_PDF_BYTES) {
      return {
        verified: false,
        verifiedModelMatch: false,
        pageCount: null,
        notes: 'Skipped: PDF exceeds 30 MB verification cap',
        isPdf: false,
      };
    }

    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength > MAX_FINDER_PDF_BYTES) {
      return {
        verified: false,
        verifiedModelMatch: false,
        pageCount: null,
        notes: 'Skipped: downloaded PDF exceeds 30 MB cap',
        isPdf: false,
      };
    }

    if (!isPdfMagicBytes(bytes)) {
      return {
        verified: true,
        verifiedModelMatch: false,
        pageCount: null,
        notes: 'HTML or non-PDF resource (can be imported as web guide)',
        isPdf: false,
      };
    }

    const proxy = await getDocumentProxy(new Uint8Array(bytes));
    const { totalPages, text } = await extractText(proxy, { mergePages: false });
    const pages = Array.isArray(text) ? text : [String(text ?? '')];

    const samplePages = [
      pages[0] ?? '',
      pages[1] ?? '',
      pages[2] ?? '',
      pages[pages.length - 1] ?? '',
    ].filter(Boolean);

    const sampleJoined = samplePages.join('\n');
    const normSample = normalizeModelNumber(sampleJoined);
    const normTargetModel = normalizeModelNumber(params.model);
    const normBrand = params.brand?.trim().toLowerCase() ?? '';

    let modelMatched = Boolean(
      normTargetModel && normSample.includes(normTargetModel)
    );
    const brandMatched = Boolean(
      !normBrand || sampleJoined.toLowerCase().includes(normBrand)
    );

    let notes = `Verified PDF (${totalPages} pages)`;

    if (!modelMatched && normTargetModel) {
      const profile = await extractDocumentProfile(samplePages);
      const coveredMatch = profile.covered_models.some((cm) =>
        normalizeModelNumber(cm).includes(normTargetModel)
      );
      if (coveredMatch) {
        modelMatched = true;
        notes = `Verified PDF (${totalPages} pages) • Covered model match via document profile`;
      } else {
        notes = `Verified PDF (${totalPages} pages) • Model "${params.model}" not seen on opening pages (covered: ${profile.covered_models.slice(0, 3).join(', ') || 'none detected'})`;
      }
    } else if (modelMatched && brandMatched) {
      notes = `Exact brand & model match confirmed (${totalPages} pages)`;
    }

    return {
      verified: true,
      verifiedModelMatch: modelMatched,
      pageCount: totalPages,
      notes,
      isPdf: true,
    };
  } catch (err) {
    return {
      verified: false,
      verifiedModelMatch: false,
      pageCount: null,
      notes: err instanceof Error ? err.message : 'Verification failed',
      isPdf: false,
    };
  }
}
