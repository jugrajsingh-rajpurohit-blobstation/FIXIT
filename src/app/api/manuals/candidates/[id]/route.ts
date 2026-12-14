import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getWorkspaceContext } from '@/lib/db/workshop';

const updateCandidateSchema = z.object({
  status: z.enum(['found', 'verified', 'imported', 'rejected']),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { supabase, user } = await getWorkspaceContext();
  if (!supabase || !user) {
    return NextResponse.json({ error: 'Database not configured' }, { status: 503 });
  }

  const { id } = await context.params;
  const json = await req.json().catch(() => null);
  const parsed = updateCandidateSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid status' }, { status: 400 });
  }

  const { data, error } = await supabase
    .from('manual_candidates')
    .update({ status: parsed.data.status })
    .eq('id', id)
    .eq('user_id', user.id)
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ candidate: data });
}
