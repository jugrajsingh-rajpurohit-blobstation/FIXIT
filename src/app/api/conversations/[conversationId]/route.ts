import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getWorkspaceContext } from '@/lib/db/workshop';

const updateConversationSchema = z.object({
  status: z.enum(['open', 'resolved', 'archived']).optional(),
  title: z.string().trim().min(1).max(120).optional(),
  issue_summary: z.string().trim().max(500).nullable().optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ conversationId: string }> }
) {
  const { supabase, user } = await getWorkspaceContext();
  if (!supabase || !user) {
    return NextResponse.json({ error: 'Database not configured' }, { status: 503 });
  }

  const { conversationId } = await context.params;
  const json = await req.json().catch(() => null);
  const parsed = updateConversationSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid payload' }, { status: 400 });
  }

  const { data, error } = await supabase
    .from('conversations')
    .update({
      ...parsed.data,
      updated_at: new Date().toISOString(),
    })
    .eq('id', conversationId)
    .eq('user_id', user.id)
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ conversation: data });
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ conversationId: string }> }
) {
  const { supabase, user } = await getWorkspaceContext();
  if (!supabase || !user) {
    return NextResponse.json({ error: 'Database not configured' }, { status: 503 });
  }

  const { conversationId } = await context.params;
  const { error } = await supabase
    .from('conversations')
    .delete()
    .eq('id', conversationId)
    .eq('user_id', user.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ deleted: true });
}
