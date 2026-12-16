import crypto from 'node:crypto';
import { JSDOM } from 'jsdom';
import { NextResponse } from 'next/server';
import { getWorkspaceContext } from '@/lib/db/workshop';
import { isAggregatorDomain } from '@/lib/manuals/queries';
import { MAX_PDF_BYTES, isPdfMagicBytes } from '@/lib/pdf/extract';
import { sanitizeFilename } from '@/lib/utils';
import { enqueueManualIngestion } from '@/lib/rag/enqueue';
import {
  EMBEDDING_DIMS,
  GEMINI_EMBEDDING_MODEL,
} from '@/lib/ai/modelRouter';
import {
  BROWSER_FETCH_HEADERS,
  extractWebPageMarkdown,
  looksLikeHtml,
} from '@/lib/web/readability';
import {
  fetchIFixitGuideDetail,
  searchIFixitCatalog,
} from '@/lib/manuals/catalogs';
import { ingestTextGuideManual } from '@/lib/rag/ingest';

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { supabase, user } = await getWorkspaceContext();
  if (!supabase || !user) {
    return NextResponse.json({ error: 'Database not configured' }, { status: 503 });
  }

  const { id } = await context.params;
  const { data: candidate } = await supabase
    .from('manual_candidates')
    .select('*')
    .eq('id', id)
    .eq('user_id', user.id)
    .maybeSingle();

  if (!candidate) {
    return NextResponse.json({ error: 'Candidate not found' }, { status: 404 });
  }

  if (isAggregatorDomain(candidate.domain)) {
    return NextResponse.json(
      {
        error:
          'This domain is link-only due to terms of service. Open the URL directly in your browser.',
      },
      { status: 400 }
    );
  }

  // Idempotent: a duplicate click or retry returns the already-imported manual
  const { data: existing } = await supabase
    .from('manuals')
    .select('*')
    .eq('device_id', candidate.device_id)
    .eq('source_url', candidate.url)
    .maybeSingle();

  if (existing) {
    await supabase
      .from('manual_candidates')
      .update({ status: 'imported' })
      .eq('id', candidate.id);
    return NextResponse.json(
      { manual: existing, mode: 'existing' },
      { status: 200 }
    );
  }

  const { data: device } = await supabase
    .from('devices')
    .select('id, name, brand, model_number')
    .eq('id', candidate.device_id)
    .eq('user_id', user.id)
    .single();

  if (!device) {
    return NextResponse.json({ error: 'Device not found' }, { status: 404 });
  }

  // Case 1: iFixit repair guide
  if (candidate.provider === 'ifixit') {
    const matchId = /\/(\d+)(?:$|\?)/.exec(candidate.url);
    let guideDetail = matchId
      ? await fetchIFixitGuideDetail(Number.parseInt(matchId[1], 10))
      : null;

    if (!guideDetail) {
      const searched = await searchIFixitCatalog(candidate.title);
      const firstId = searched.find((s) => s.guideId)?.guideId;
      if (firstId) guideDetail = await fetchIFixitGuideDetail(firstId);
    }

    if (guideDetail) {
      const md = [
        `# ${guideDetail.title}`,
        `Source: iFixit (${guideDetail.url}) — License: CC BY-NC-SA`,
        guideDetail.summary,
        guideDetail.tools.length > 0
          ? `## Tools Required\n${guideDetail.tools.map((t) => `- ${t}`).join('\n')}`
          : '',
        guideDetail.parts.length > 0
          ? `## Parts\n${guideDetail.parts.map((p) => `- ${p}`).join('\n')}`
          : '',
        '## Steps',
        ...guideDetail.steps.map(
          (s) => `### Step ${s.number}: ${s.title}\n${s.lines.join('\n')}`
        ),
      ]
        .filter(Boolean)
        .join('\n\n');

      const { data: manual, error: insErr } = await supabase
        .from('manuals')
        .insert({
          device_id: device.id,
          user_id: user.id,
          source_type: 'ifixit',
          title: guideDetail.title,
          source_url: candidate.url,
          embedding_model: GEMINI_EMBEDDING_MODEL,
          embedding_dims: EMBEDDING_DIMS,
          status: 'queued',
        })
        .select()
        .single();

      if (insErr || !manual) {
        return NextResponse.json(
          { error: insErr?.message ?? 'Failed to insert guide' },
          { status: 500 }
        );
      }

      await ingestTextGuideManual({
        manualId: manual.id,
        deviceId: device.id,
        userId: user.id,
        brand: device.brand,
        model: device.model_number,
        markdownPages: [md],
      });

      await supabase
        .from('manual_candidates')
        .update({ status: 'imported' })
        .eq('id', candidate.id);

      return NextResponse.json({ manual, mode: 'ifixit' }, { status: 201 });
    }
  }

  // Case 2: Download the URL once — PDFs are stored, other bytes are reused
  // for HTML extraction below instead of fetching a second time.
  const failReasons: string[] = [];
  let prefetched: Uint8Array | null = null;
  let resolvedUrl = candidate.url;

  const fetchCandidate = (url: string) =>
    fetch(url, {
      headers: BROWSER_FETCH_HEADERS,
      signal: AbortSignal.timeout(45000),
    });

  const persistPdfManual = async (bytes: Uint8Array) => {
    if (bytes.byteLength > MAX_PDF_BYTES) {
      return NextResponse.json(
        { error: 'Remote PDF exceeds the 25 MB free-tier storage cap.' },
        { status: 400 }
      );
    }

    const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
    const safeName = sanitizeFilename(`${candidate.title || 'manual'}.pdf`);
    const storagePath = `${user.id}/${device.id}/${sha256.slice(0, 12)}-${safeName}`;

    const { error: uploadErr } = await supabase.storage
      .from('manuals')
      .upload(storagePath, bytes, {
        contentType: 'application/pdf',
        upsert: true,
      });

    if (uploadErr) {
      return NextResponse.json(
        { error: `Storage upload failed: ${uploadErr.message}` },
        { status: 500 }
      );
    }

    const sourceType =
      candidate.provider === 'archive_org' ? 'archive_org' : 'finder_pdf';

    const { data: manual, error: insertErr } = await supabase
      .from('manuals')
      .insert({
        device_id: device.id,
        user_id: user.id,
        source_type: sourceType,
        title: candidate.title,
        source_url: candidate.url,
        storage_path: storagePath,
        file_sha256: sha256,
        embedding_model: GEMINI_EMBEDDING_MODEL,
        embedding_dims: EMBEDDING_DIMS,
        status: 'queued',
      })
      .select()
      .single();

    if (insertErr || !manual) {
      return NextResponse.json(
        { error: insertErr?.message ?? 'Failed to insert manual' },
        { status: 500 }
      );
    }

    await supabase
      .from('manual_candidates')
      .update({ status: 'imported' })
      .eq('id', candidate.id);

    const runner = await enqueueManualIngestion(manual.id, user.id);
    return NextResponse.json({ manual, runner, mode: 'pdf' }, { status: 201 });
  };

  try {
    const res = await fetchCandidate(candidate.url);

    if (!res.ok) {
      failReasons.push(describeHttpFailure(res.status));
    } else {
      resolvedUrl = res.url || candidate.url;
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (isPdfMagicBytes(bytes)) {
        return await persistPdfManual(bytes);
      }
      prefetched = bytes;
    }
  } catch (err) {
    console.warn('[import] Candidate download failed:', err);
    failReasons.push(describeFetchError(err));
  }

  // Manufacturer download pages are often an HTML wrapper (meta-refresh or a
  // "click to download" link) around the real PDF — follow one hop.
  if (prefetched && looksLikeHtml(prefetched)) {
    const pdfUrl = findLinkedPdf(prefetched, resolvedUrl);
    if (pdfUrl) {
      try {
        const res = await fetchCandidate(pdfUrl);
        if (!res.ok) {
          failReasons.push(describeHttpFailure(res.status));
        } else {
          const bytes = new Uint8Array(await res.arrayBuffer());
          if (isPdfMagicBytes(bytes)) {
            return await persistPdfManual(bytes);
          }
        }
      } catch (err) {
        console.warn('[import] Linked PDF download failed:', err);
        failReasons.push(describeFetchError(err));
      }
    }
  }

  // .pdf-URL candidates never fall into HTML extraction — a failed download
  // errors out instead of importing a bot-challenge page as "text".
  if (/\.pdf($|[?#])/i.test(candidate.url)) {
    const detail = failReasons.length
      ? ` (${failReasons.join('; ')})`
      : '';
    return NextResponse.json(
      {
        error: `Could not download this PDF${detail}. Open the link in your browser and upload the file manually.`,
      },
      { status: 422 }
    );
  }

  // Case 3: No PDF -> extract the HTML support page via Readability and ingest as web_guide
  const extractedWeb = await extractWebPageMarkdown(resolvedUrl, {
    prefetched,
  });
  if (!extractedWeb) {
    const detail = failReasons.length
      ? ` (${failReasons.join('; ')})`
      : '';
    return NextResponse.json(
      {
        error: `Could not import this link — no PDF or readable manual content found${detail}. Try opening it in your browser and uploading the PDF manually.`,
      },
      { status: 422 }
    );
  }

  // Bot-challenge / stub pages must not be saved as manual content
  const webBody = extractedWeb.markdown.trim();
  if (webBody.length < 400 || BOT_CHALLENGE_MARKERS.test(webBody.slice(0, 3000))) {
    return NextResponse.json(
      {
        error:
          'The site answered with a bot-verification page instead of the manual — it blocks automated downloads. Open the link in your browser and upload the PDF manually.',
      },
      { status: 422 }
    );
  }

  const { data: webManual, error: webErr } = await supabase
    .from('manuals')
    .insert({
      device_id: device.id,
      user_id: user.id,
      source_type: 'web_guide',
      title: extractedWeb.title || candidate.title,
      source_url: candidate.url,
      embedding_model: GEMINI_EMBEDDING_MODEL,
      embedding_dims: EMBEDDING_DIMS,
      status: 'queued',
    })
    .select()
    .single();

  if (webErr || !webManual) {
    return NextResponse.json(
      { error: webErr?.message ?? 'Failed to create web guide record' },
      { status: 500 }
    );
  }

  await ingestTextGuideManual({
    manualId: webManual.id,
    deviceId: device.id,
    userId: user.id,
    brand: device.brand,
    model: device.model_number,
    markdownPages: [`# ${extractedWeb.title}\nSource: ${candidate.url}\n\n${extractedWeb.markdown}`],
  });

  await supabase
    .from('manual_candidates')
    .update({ status: 'imported' })
    .eq('id', candidate.id);

  return NextResponse.json(
    { manual: webManual, mode: 'web_guide' },
    { status: 201 }
  );
}

const BOT_CHALLENGE_MARKERS =
  /challenge-login|sign in instead|continue to the page|verify you are human|just a moment|checking (your|the) browser|attention required|enable javascript|access denied|are you a robot/i;

function describeHttpFailure(status: number): string {
  if (status === 401 || status === 403 || status === 429) {
    return `the site blocked automated download (HTTP ${status})`;
  }
  if (status === 404) return 'the link is dead (HTTP 404)';
  return `the site returned HTTP ${status}`;
}

function describeFetchError(err: unknown): string {
  if (err instanceof Error) {
    if (err.name === 'TimeoutError' || err.name === 'AbortError') {
      return 'the site took too long to respond';
    }
    return `the download failed (${err.message.slice(0, 120)})`;
  }
  return 'the download failed';
}

// Finds a direct .pdf link on an HTML download/landing page (meta-refresh or
// anchor) so wrapper pages resolve to the real document.
function findLinkedPdf(
  htmlBytes: Uint8Array,
  baseUrl: string
): string | null {
  try {
    const dom = new JSDOM(Buffer.from(htmlBytes), { url: baseUrl });
    const doc = dom.window.document;

    const meta = Array.from(doc.querySelectorAll('meta[http-equiv]')).find(
      (m) => m.getAttribute('http-equiv')?.toLowerCase() === 'refresh'
    );
    const refreshUrl = /url=['"]?([^'";\s]+)/i.exec(
      meta?.getAttribute('content') ?? ''
    )?.[1];
    if (refreshUrl && /\.pdf($|[?#])/i.test(refreshUrl)) {
      const target = new URL(refreshUrl, baseUrl);
      if (/^https?:$/i.test(target.protocol)) return target.href;
    }

    const anchors = Array.from(doc.querySelectorAll('a[href]')).slice(0, 300);
    for (const anchor of anchors) {
      const href = anchor.getAttribute('href') ?? '';
      if (!/\.pdf($|[?#])/i.test(href)) continue;
      const target = new URL(href, baseUrl);
      if (/^https?:$/i.test(target.protocol)) return target.href;
    }
  } catch {
    // Not parseable as HTML — fall through
  }
  return null;
}
