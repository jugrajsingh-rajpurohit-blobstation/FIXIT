import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { getWorkspaceContext } from '@/lib/db/workshop';
import {
  MAX_PDF_BYTES,
  MAX_PDF_PAGES,
  isPdfMagicBytes,
} from '@/lib/pdf/extract';
import { getDocumentProxy } from 'unpdf';
import { sanitizeFilename } from '@/lib/utils';
import { enqueueManualIngestion } from '@/lib/rag/enqueue';
import { GEMINI_EMBEDDING_MODEL, EMBEDDING_DIMS } from '@/lib/ai/modelRouter';

export async function POST(req: Request) {
  const { supabase, user } = await getWorkspaceContext();
  if (!supabase || !user) {
    return NextResponse.json({ error: 'Database not configured' }, { status: 503 });
  }

  const formData = await req.formData().catch(() => null);
  const file = formData?.get('file');
  const deviceId = String(formData?.get('deviceId') ?? '').trim();
  const customTitle = String(formData?.get('title') ?? '').trim();

  if (!(file instanceof File) || !deviceId) {
    return NextResponse.json(
      { error: 'Both "file" (PDF) and "deviceId" are required.' },
      { status: 400 }
    );
  }

  if (file.size > MAX_PDF_BYTES) {
    return NextResponse.json(
      { error: 'PDF exceeds the 25 MB upload cap.' },
      { status: 400 }
    );
  }

  // Verify device ownership
  const { data: device } = await supabase
    .from('devices')
    .select('id, name')
    .eq('id', deviceId)
    .eq('user_id', user.id)
    .maybeSingle();

  if (!device) {
    return NextResponse.json({ error: 'Device not found' }, { status: 404 });
  }

  const arrayBuffer = await file.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);

  if (!isPdfMagicBytes(bytes)) {
    return NextResponse.json(
      { error: 'Invalid PDF file (missing %PDF magic header).' },
      { status: 400 }
    );
  }

  // Verify page limit cheaply before storing
  let pageCount = 0;
  try {
    const proxy = await getDocumentProxy(new Uint8Array(bytes));
    pageCount = proxy.numPages;
    if (pageCount > MAX_PDF_PAGES) {
      return NextResponse.json(
        { error: `PDF has ${pageCount} pages, exceeding the ${MAX_PDF_PAGES}-page limit.` },
        { status: 400 }
      );
    }
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? `Unreadable or encrypted PDF: ${err.message}`
            : 'Failed to inspect PDF.',
      },
      { status: 400 }
    );
  }

  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');

  // Dedupe by file_sha256 for this device
  const { data: existing } = await supabase
    .from('manuals')
    .select('*')
    .eq('device_id', deviceId)
    .eq('user_id', user.id)
    .eq('file_sha256', sha256)
    .maybeSingle();

  if (existing && existing.status === 'ready') {
    return NextResponse.json({
      manual: existing,
      deduplicated: true,
      message: 'This identical manual is already indexed for this device.',
    });
  }

  const safeName = sanitizeFilename(file.name || 'manual.pdf');
  const storagePath = `${user.id}/${deviceId}/${sha256.slice(0, 12)}-${safeName}`;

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

  const title = customTitle || file.name.replace(/\.pdf$/i, '') || `${device.name} Manual`;

  const { data: manual, error: insertErr } = await supabase
    .from('manuals')
    .insert({
      device_id: deviceId,
      user_id: user.id,
      source_type: 'upload',
      title,
      storage_path: storagePath,
      file_sha256: sha256,
      page_count: pageCount,
      embedding_model: GEMINI_EMBEDDING_MODEL,
      embedding_dims: EMBEDDING_DIMS,
      status: 'queued',
    })
    .select()
    .single();

  if (insertErr || !manual) {
    return NextResponse.json(
      { error: insertErr?.message ?? 'Failed to record manual' },
      { status: 500 }
    );
  }

  const runner = await enqueueManualIngestion(manual.id, user.id);

  return NextResponse.json(
    { manual, runner, deduplicated: false },
    { status: 201 }
  );
}
