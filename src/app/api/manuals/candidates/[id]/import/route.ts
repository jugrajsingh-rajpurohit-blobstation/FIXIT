import crypto from 'node:crypto';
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
import { extractWebPageMarkdown } from '@/lib/web/readability';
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

  // Case 2: Try downloading as PDF first
  try {
    const res = await fetch(candidate.url, {
      headers: { 'User-Agent': 'ManualMateAI/1.0 (+https://localhost:3000)' },
      signal: AbortSignal.timeout(15000),
    });

    if (!res.ok) {
      throw new Error(`Remote host returned HTTP ${res.status}`);
    }

    const bytes = new Uint8Array(await res.arrayBuffer());
    if (isPdfMagicBytes(bytes)) {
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
        throw new Error(`Storage upload failed: ${uploadErr.message}`);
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
        throw new Error(insertErr?.message ?? 'Failed to insert manual');
      }

      await supabase
        .from('manual_candidates')
        .update({ status: 'imported' })
        .eq('id', candidate.id);

      const runner = await enqueueManualIngestion(manual.id, user.id);
      return NextResponse.json({ manual, runner, mode: 'pdf' }, { status: 201 });
    }
  } catch (err) {
    console.warn('[import] PDF download failed, attempting Readability HTML guide:', err);
  }

  // Case 3: No PDF -> extract HTML support page via Readability and ingest as web_guide
  const extractedWeb = await extractWebPageMarkdown(candidate.url);
  if (!extractedWeb) {
    return NextResponse.json(
      { error: 'Could not import PDF or extract readable HTML from this URL.' },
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
