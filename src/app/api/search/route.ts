import { NextResponse } from 'next/server';
import { getWorkspaceContext } from '@/lib/db/workshop';

export async function GET(req: Request) {
  const { supabase, user } = await getWorkspaceContext();
  if (!supabase || !user) {
    return NextResponse.json({ error: 'Database not configured' }, { status: 503 });
  }

  const q = (new URL(req.url).searchParams.get('q') ?? '').trim();
  if (q.length < 2) {
    return NextResponse.json({ devices: [], conversations: [], manuals: [] });
  }

  const pattern = `%${q}%`;

  const [{ data: devices }, { data: conversations }, { data: manuals }] =
    await Promise.all([
      supabase
        .from('devices')
        .select('id, section_id, name, brand, model_number, category')
        .eq('user_id', user.id)
        .or(
          `name.ilike.${pattern},brand.ilike.${pattern},model_number.ilike.${pattern},category.ilike.${pattern}`
        )
        .limit(10),
      supabase
        .from('conversations')
        .select('id, device_id, title, status, updated_at')
        .eq('user_id', user.id)
        .or(`title.ilike.${pattern},issue_summary.ilike.${pattern}`)
        .limit(10),
      supabase
        .from('manuals')
        .select('id, device_id, title, source_type, status')
        .eq('user_id', user.id)
        .ilike('title', pattern)
        .limit(10),
    ]);

  return NextResponse.json({
    devices: devices ?? [],
    conversations: conversations ?? [],
    manuals: manuals ?? [],
  });
}
