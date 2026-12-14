import { NextResponse } from 'next/server';
import { getWorkspaceContext } from '@/lib/db/workshop';
import { enqueueManualIngestion } from '@/lib/rag/enqueue';

export async function GET(
  _req: Request,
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

  return NextResponse.json({ manual, signedUrl });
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
    .select('id, storage_path')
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

  return NextResponse.json({ deleted: true });
}
