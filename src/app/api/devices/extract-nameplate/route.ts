import { NextResponse } from 'next/server';
import { getWorkspaceContext } from '@/lib/db/workshop';
import { extractNameplateFromImage } from '@/lib/ai/nameplate';
import { hasGeminiConfig } from '@/lib/env';

const ALLOWED_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
]);

export async function POST(req: Request) {
  const { supabase, user } = await getWorkspaceContext();
  if (!supabase || !user) {
    return NextResponse.json({ error: 'Database not configured' }, { status: 503 });
  }

  if (!hasGeminiConfig()) {
    return NextResponse.json(
      { error: 'GOOGLE_GENERATIVE_AI_API_KEY is not configured.' },
      { status: 503 }
    );
  }

  const formData = await req.formData().catch(() => null);
  const file = formData?.get('image');
  if (!(file instanceof File)) {
    return NextResponse.json(
      { error: 'Please attach an image file under field "image".' },
      { status: 400 }
    );
  }

  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    return NextResponse.json(
      { error: 'Unsupported image format. Upload JPEG, PNG, or WebP.' },
      { status: 400 }
    );
  }

  if (file.size > 10 * 1024 * 1024) {
    return NextResponse.json(
      { error: 'Image must be smaller than 10 MB.' },
      { status: 400 }
    );
  }

  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const extracted = await extractNameplateFromImage(bytes, file.type, user.id);
    return NextResponse.json({ extraction: extracted });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : 'Failed to extract nameplate info.',
      },
      { status: 500 }
    );
  }
}
