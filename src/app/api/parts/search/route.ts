import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getWorkspaceContext } from '@/lib/db/workshop';
import { searchPartsWithCache } from '@/lib/parts/search';

const searchSchema = z.object({
  partName: z.string().trim().min(1).max(120),
  partNumber: z.string().trim().max(80).nullable().optional(),
  brand: z.string().trim().max(80).nullable().optional(),
});

export async function POST(req: Request) {
  const { supabase, user } = await getWorkspaceContext();
  if (!supabase || !user) {
    return NextResponse.json({ error: 'Database not configured' }, { status: 503 });
  }

  const json = await req.json().catch(() => null);
  const parsed = searchSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid part search parameters' }, { status: 400 });
  }

  const result = await searchPartsWithCache({
    partName: parsed.data.partName,
    partNumber: parsed.data.partNumber,
    brand: parsed.data.brand,
    userId: user.id,
  });

  return NextResponse.json(result);
}
