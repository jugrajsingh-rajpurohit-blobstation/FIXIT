import { NextResponse } from 'next/server';
import { getWorkspaceContext } from '@/lib/db/workshop';
import { enqueueManualIngestion } from '@/lib/rag/enqueue';

export async function GET(
  req: Request,
  context: { params: Promise<{ manualId: string }> }
) {
  const { supabase, user } = await getWorkspaceContext();
  if (!supabase || !user) {
    return NextResponse.json({ error: 'Database not configured' }, { status: 503 });
  }

  const { manualId } = await context.params;
  const { data: manual, error } = await supabase
    .from('manuals')
    .select('*')
    .eq('id', manualId)
    .eq('user_id', user.id)
    .maybeSingle();

  if (error || !manual) {
    return NextResponse.json({ error: 'Manual not found' }, { status: 404 });
  }

  let signedUrl: string | null = null;
  if (manual.storage_path) {
    const { data: signed } = await supabase.storage
      .from('manuals')
      .createSignedUrl(manual.storage_path, 3600);
    signedUrl = signed?.signedUrl ?? null;
  }

  // Text-only manuals (web_guide, iFixit) have no PDF — return their indexed
  // content so the viewer can display it instead of an error.
  let textContent: string | null = null;
  const wantsText = new URL(req.url).searchParams.get('withText') === '1';
  if (wantsText && !manual.storage_path) {
    const { data: chunks } = await supabase
      .from('manual_chunks')
      .select('section_path, content')
      .eq('manual_id', manualId)
      .eq('user_id', user.id)
      .order('chunk_index', { ascending: true });
    const joined = (chunks ?? [])
      .map((c) => `## ${c.section_path}\n${c.content}`)
      .join('\n\n')
      .trim();
    textContent = joined ? joined.slice(0, 60000) : null;
  }

  return NextResponse.json({ manual, signedUrl, textContent });
}

export async function POST(
  _req: Request,
  context: { params: Promise<{ manualId: string }> }
) {
  const { supabase, user } = await getWorkspaceContext();
  if (!supabase || !user) {
    return NextResponse.json({ error: 'Database not configured' }, { status: 503 });
  }

  const { manualId } = await context.params;
  const { data: manual } = await supabase
    .from('manuals')
    .select('*')
    .eq('id', manualId)
    .eq('user_id', user.id)
    .maybeSingle();

  if (!manual) {
    return NextResponse.json({ error: 'Manual not found' }, { status: 404 });
  }

  await supabase
    .from('manuals')
    .update({ status: 'queued', error_message: null })
    .eq('id', manualId)
    .eq('user_id', user.id);

  const runner = await enqueueManualIngestion(manualId, user.id);
  return NextResponse.json({ requeued: true, runner });
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ manualId: string }> }
) {
  const { supabase, user } = await getWorkspaceContext();
  if (!supabase || !user) {
    return NextResponse.json({ error: 'Database not configured' }, { status: 503 });
  }

  const { manualId } = await context.params;
  const { data: manual } = await supabase
    .from('manuals')
    .select('id, storage_path, source_url, device_id')
    .eq('id', manualId)
    .eq('user_id', user.id)
    .maybeSingle();

  if (!manual) {
    return NextResponse.json({ error: 'Manual not found' }, { status: 404 });
  }

  if (manual.storage_path) {
    await supabase.storage.from('manuals').remove([manual.storage_path]);
  }

  const { error } = await supabase
    .from('manuals')
    .delete()
    .eq('id', manualId)
    .eq('user_id', user.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // Let candidates that produced this manual become importable again
  if (manual.source_url) {
    await supabase
      .from('manual_candidates')
      .update({ status: 'verified' })
      .eq('device_id', manual.device_id)
      .eq('url', manual.source_url)
      .eq('status', 'imported')
      .eq('verified', true);
    await supabase
      .from('manual_candidates')
      .update({ status: 'found' })
      .eq('device_id', manual.device_id)
      .eq('url', manual.source_url)
      .eq('status', 'imported')
      .eq('verified', false);
  }

  return NextResponse.json({ deleted: true });
}
