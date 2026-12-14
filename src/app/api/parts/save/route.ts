import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getWorkspaceContext } from '@/lib/db/workshop';

const savePartSchema = z.object({
  deviceId: z.string().uuid(),
  partName: z.string().trim().min(1).max(160),
  partNumber: z.string().trim().max(80).nullable().optional(),
  notes: z.string().trim().max(400).nullable().optional(),
  offers: z.array(z.any()).optional(),
});

export async function POST(req: Request) {
  const { supabase, user } = await getWorkspaceContext();
  if (!supabase || !user) {
    return NextResponse.json({ error: 'Database not configured' }, { status: 503 });
  }

  const json = await req.json().catch(() => null);
  const parsed = savePartSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid part payload' }, { status: 400 });
  }

  const { data, error } = await supabase
    .from('saved_parts')
    .insert({
      device_id: parsed.data.deviceId,
      user_id: user.id,
      part_name: parsed.data.partName,
      part_number: parsed.data.partNumber ?? null,
      notes: parsed.data.notes ?? null,
      offers: parsed.data.offers ?? [],
    })
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ part: data }, { status: 201 });
}

export async function DELETE(req: Request) {
  const { supabase, user } = await getWorkspaceContext();
  if (!supabase || !user) {
    return NextResponse.json({ error: 'Database not configured' }, { status: 503 });
  }

  const partId = new URL(req.url).searchParams.get('id');
  if (!partId) {
    return NextResponse.json({ error: 'Missing part id' }, { status: 400 });
  }

  const { error } = await supabase
    .from('saved_parts')
    .delete()
    .eq('id', partId)
    .eq('user_id', user.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ deleted: true });
}
