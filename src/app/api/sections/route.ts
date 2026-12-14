import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getWorkspaceContext, listSectionsWithStats } from '@/lib/db/workshop';

const createSectionSchema = z.object({
  name: z.string().trim().min(1).max(80),
  icon: z.string().trim().min(1).max(40).optional(),
  description: z.string().trim().max(240).optional(),
});

export async function GET() {
  const { supabase, user } = await getWorkspaceContext();
  if (!supabase || !user) {
    return NextResponse.json({ error: 'Database not configured' }, { status: 503 });
  }

  const sections = await listSectionsWithStats(user.id);
  return NextResponse.json({ sections });
}

export async function POST(req: Request) {
  const { supabase, user } = await getWorkspaceContext();
  if (!supabase || !user) {
    return NextResponse.json({ error: 'Database not configured' }, { status: 503 });
  }

  const json = await req.json().catch(() => null);
  const parsed = createSectionSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const { data, error } = await supabase
    .from('sections')
    .insert({
      user_id: user.id,
      name: parsed.data.name,
      icon: parsed.data.icon ?? 'folder',
      description: parsed.data.description ?? null,
    })
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ section: data }, { status: 201 });
}
