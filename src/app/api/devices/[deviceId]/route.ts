import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getWorkspaceContext, getDeviceWorkspaceData } from '@/lib/db/workshop';
import { normalizeModelNumber } from '@/lib/utils';

const updateDeviceSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  brand: z.string().trim().max(80).nullable().optional(),
  model_number: z.string().trim().max(80).nullable().optional(),
  serial_number: z.string().trim().max(80).nullable().optional(),
  category: z.string().trim().max(80).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  section_id: z.string().uuid().optional(),
});

export async function GET(
  _req: Request,
  context: { params: Promise<{ deviceId: string }> }
) {
  const { supabase, user } = await getWorkspaceContext();
  if (!supabase || !user) {
    return NextResponse.json({ error: 'Database not configured' }, { status: 503 });
  }

  const { deviceId } = await context.params;
  const data = await getDeviceWorkspaceData(deviceId, user.id);
  if (!data) {
    return NextResponse.json({ error: 'Device not found' }, { status: 404 });
  }

  return NextResponse.json(data);
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ deviceId: string }> }
) {
  const { supabase, user } = await getWorkspaceContext();
  if (!supabase || !user) {
    return NextResponse.json({ error: 'Database not configured' }, { status: 503 });
  }

  const { deviceId } = await context.params;
  const json = await req.json().catch(() => null);
  const parsed = updateDeviceSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const payload: Record<string, unknown> = { ...parsed.data };
  if ('model_number' in parsed.data) {
    payload.normalized_model = parsed.data.model_number
      ? normalizeModelNumber(parsed.data.model_number)
      : null;
  }

  const { data, error } = await supabase
    .from('devices')
    .update(payload)
    .eq('id', deviceId)
    .eq('user_id', user.id)
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ device: data });
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ deviceId: string }> }
) {
  const { supabase, user } = await getWorkspaceContext();
  if (!supabase || !user) {
    return NextResponse.json({ error: 'Database not configured' }, { status: 503 });
  }

  const { deviceId } = await context.params;

  // Clean up stored PDF files in Supabase Storage before cascade deleting row
  const { data: manuals } = await supabase
    .from('manuals')
    .select('storage_path')
    .eq('device_id', deviceId)
    .eq('user_id', user.id);

  const paths = (manuals ?? [])
    .map((m) => m.storage_path)
    .filter((p): p is string => Boolean(p));

  if (paths.length > 0) {
    await supabase.storage.from('manuals').remove(paths);
  }

  const { error } = await supabase
    .from('devices')
    .delete()
    .eq('id', deviceId)
    .eq('user_id', user.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ deleted: true });
}
