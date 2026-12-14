import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getWorkspaceContext } from '@/lib/db/workshop';
import { consumeQuota } from '@/lib/search/quotaGuard';
import { runManualFinderForDevice } from '@/lib/manuals/finder';

const discoverSchema = z.object({
  deviceId: z.string().uuid(),
});

export async function POST(req: Request) {
  const { supabase, user } = await getWorkspaceContext();
  if (!supabase || !user) {
    return NextResponse.json({ error: 'Database not configured' }, { status: 503 });
  }

  const json = await req.json().catch(() => null);
  const parsed = discoverSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid deviceId' }, { status: 400 });
  }

  const { data: device } = await supabase
    .from('devices')
    .select('id, model_number, name')
    .eq('id', parsed.data.deviceId)
    .eq('user_id', user.id)
    .maybeSingle();

  if (!device) {
    return NextResponse.json({ error: 'Device not found' }, { status: 404 });
  }

  const quota = await consumeQuota('finder_user_daily', 1, user.id);
  if (!quota.allowed) {
    return NextResponse.json(
      { error: 'Daily manual-finder limit reached. Try again tomorrow.' },
      { status: 429 }
    );
  }

  try {
    const candidates = await runManualFinderForDevice({
      deviceId: device.id,
      userId: user.id,
    });
    return NextResponse.json({ candidates });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : 'Manual discovery search failed.',
      },
      { status: 500 }
    );
  }
}
