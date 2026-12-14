import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getWorkspaceContext } from '@/lib/db/workshop';
import { normalizeModelNumber } from '@/lib/utils';

const createDeviceSchema = z.object({
  section_id: z.string().uuid(),
  name: z.string().trim().min(1).max(120),
  brand: z.string().trim().max(80).nullable().optional(),
  model_number: z.string().trim().max(80).nullable().optional(),
  serial_number: z.string().trim().max(80).nullable().optional(),
  category: z.string().trim().max(80).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});

export async function GET(req: Request) {
  const { supabase, user } = await getWorkspaceContext();
  if (!supabase || !user) {
    return NextResponse.json({ error: 'Database not configured' }, { status: 503 });
  }

  const sectionId = new URL(req.url).searchParams.get('sectionId');
  let query = supabase
    .from('devices')
    .select('*')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false });

  if (sectionId) {
    query = query.eq('section_id', sectionId);
  }

  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ devices: data ?? [] });
}

export async function POST(req: Request) {
  const { supabase, user } = await getWorkspaceContext();
  if (!supabase || !user) {
    return NextResponse.json({ error: 'Database not configured' }, { status: 503 });
  }

  const json = await req.json().catch(() => null);
  const parsed = createDeviceSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  // Verify the section belongs to the user
  const { data: section } = await supabase
    .from('sections')
    .select('id')
    .eq('id', parsed.data.section_id)
    .eq('user_id', user.id)
    .maybeSingle();

  if (!section) {
    return NextResponse.json({ error: 'Section not found' }, { status: 404 });
  }

  const modelNum = parsed.data.model_number?.trim() || null;
  const { data, error } = await supabase
    .from('devices')
    .insert({
      section_id: parsed.data.section_id,
      user_id: user.id,
      name: parsed.data.name,
      brand: parsed.data.brand?.trim() || null,
      model_number: modelNum,
      normalized_model: modelNum ? normalizeModelNumber(modelNum) : null,
      serial_number: parsed.data.serial_number?.trim() || null,
      category: parsed.data.category?.trim() || null,
      notes: parsed.data.notes?.trim() || null,
    })
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ device: data }, { status: 201 });
}
