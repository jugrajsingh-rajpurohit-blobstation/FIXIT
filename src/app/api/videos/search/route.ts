import { NextResponse } from 'next/server';
import { env } from '@/lib/env';
import { getWorkspaceContext } from '@/lib/db/workshop';
import { getCachedSearch, setCachedSearch } from '@/lib/search/cache';
import { consumeQuota, hasRemainingQuota } from '@/lib/search/quotaGuard';

export interface YouTubeVideoItem {
  videoId: string;
  title: string;
  channelTitle: string;
  thumbnailUrl: string;
  url: string;
}

export async function GET(req: Request) {
  const { supabase, user } = await getWorkspaceContext();
  if (!supabase || !user) {
    return NextResponse.json({ error: 'Database not configured' }, { status: 503 });
  }

  const query = (new URL(req.url).searchParams.get('q') ?? '').trim();
  if (!query) {
    return NextResponse.json({ videos: [], fallbackSearchUrl: '' });
  }

  const fallbackSearchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;

  const cached = await getCachedSearch<YouTubeVideoItem[]>('youtube', query, 24);
  if (cached) {
    return NextResponse.json({ videos: cached, fallbackSearchUrl, cached: true });
  }

  if (!env.youtubeApiKey || !(await hasRemainingQuota('youtube', user.id))) {
    return NextResponse.json({ videos: [], fallbackSearchUrl, cached: false });
  }

  const consumed = await consumeQuota('youtube', 1, user.id);
  if (!consumed.allowed) {
    return NextResponse.json({ videos: [], fallbackSearchUrl, cached: false });
  }

  try {
    const apiUrl = new URL('https://www.googleapis.com/youtube/v3/search');
    apiUrl.searchParams.set('part', 'snippet');
    apiUrl.searchParams.set('type', 'video');
    apiUrl.searchParams.set('maxResults', '4');
    apiUrl.searchParams.set('q', query);
    apiUrl.searchParams.set('key', env.youtubeApiKey);

    const res = await fetch(apiUrl, { signal: AbortSignal.timeout(7000) });
    if (!res.ok) {
      return NextResponse.json({ videos: [], fallbackSearchUrl });
    }

    const json = (await res.json()) as {
      items?: Array<{
        id?: { videoId?: string };
        snippet?: {
          title?: string;
          channelTitle?: string;
          thumbnails?: { medium?: { url?: string } };
        };
      }>;
    };

    const videos: YouTubeVideoItem[] = (json.items ?? [])
      .filter((item) => item.id?.videoId)
      .map((item) => ({
        videoId: item.id!.videoId!,
        title: item.snippet?.title ?? query,
        channelTitle: item.snippet?.channelTitle ?? 'YouTube',
        thumbnailUrl: item.snippet?.thumbnails?.medium?.url ?? '',
        url: `https://www.youtube.com/watch?v=${item.id!.videoId!}`,
      }));

    if (videos.length > 0) {
      await setCachedSearch('youtube', query, videos);
    }

    return NextResponse.json({ videos, fallbackSearchUrl, cached: false });
  } catch {
    return NextResponse.json({ videos: [], fallbackSearchUrl });
  }
}
