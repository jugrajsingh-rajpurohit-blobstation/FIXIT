import { createAdminClient } from '@/lib/supabase/admin';
import { hasSupabaseAdminConfig } from '@/lib/env';

export type QuotaProvider =
  | 'google_pse'
  | 'tavily'
  | 'serper'
  | 'serper_shopping'
  | 'gemini_chat'
  | 'gemini_ocr'
  | 'gemini_embed'
  | 'ebay'
  | 'youtube'
  | 'finder_user_daily'
  | 'chat_user_daily';

export interface QuotaPolicy {
  window: 'day' | 'month';
  limit: number;
}

export const QUOTA_POLICIES: Record<QuotaProvider, QuotaPolicy> = {
  google_pse: { window: 'day', limit: 90 }, // 100/day free w/ 10% margin
  tavily: { window: 'month', limit: 900 }, // 1000/month free w/ safety margin
  serper: { window: 'month', limit: 500 }, // preserve one-time 2500 free pool
  serper_shopping: { window: 'month', limit: 150 },
  gemini_chat: { window: 'day', limit: 400 },
  gemini_ocr: { window: 'day', limit: 200 },
  gemini_embed: { window: 'day', limit: 900 }, // ~1000 RPD free tier w/ margin
  ebay: { window: 'day', limit: 1000 },
  youtube: { window: 'day', limit: 80 }, // 10k units/day (~100 searches @ 100 units)
  finder_user_daily: { window: 'day', limit: 15 },
  chat_user_daily: { window: 'day', limit: 60 },
};

const memoryCounters = new Map<string, number>();

export function buildPeriodKey(
  window: 'day' | 'month',
  scopeId?: string
): string {
  const iso = new Date().toISOString();
  const datePart = window === 'day' ? iso.slice(0, 10) : iso.slice(0, 7);
  return scopeId ? `${window}:${datePart}:${scopeId}` : `${window}:${datePart}`;
}

export interface QuotaResult {
  allowed: boolean;
  currentCount: number;
  limit: number;
}

export async function consumeQuota(
  provider: QuotaProvider,
  amount = 1,
  scopeId?: string
): Promise<QuotaResult> {
  const policy = QUOTA_POLICIES[provider];
  const period = buildPeriodKey(policy.window, scopeId);

  if (!hasSupabaseAdminConfig()) {
    const key = `${provider}:${period}`;
    const current = memoryCounters.get(key) ?? 0;
    if (current + amount > policy.limit) {
      return { allowed: false, currentCount: current, limit: policy.limit };
    }
    const next = current + amount;
    memoryCounters.set(key, next);
    return { allowed: true, currentCount: next, limit: policy.limit };
  }

  try {
    const admin = createAdminClient();
    const { data, error } = await admin.rpc('consume_api_quota', {
      p_provider: provider,
      p_period: period,
      p_limit: policy.limit,
      p_amount: amount,
    });

    if (error || !data || data.length === 0) {
      // Fail-open softly if RPC unavailable during initial setup, log warning
      console.warn(`Quota RPC fallback for ${provider}:`, error?.message);
      return { allowed: true, currentCount: 0, limit: policy.limit };
    }

    const row = data[0] as {
      allowed: boolean;
      current_count: number;
      quota_limit: number;
    };

    return {
      allowed: row.allowed,
      currentCount: row.current_count,
      limit: row.quota_limit,
    };
  } catch (err) {
    console.warn(`Quota check failed for ${provider}:`, err);
    return { allowed: true, currentCount: 0, limit: policy.limit };
  }
}

export async function hasRemainingQuota(
  provider: QuotaProvider,
  scopeId?: string
): Promise<boolean> {
  const policy = QUOTA_POLICIES[provider];
  const period = buildPeriodKey(policy.window, scopeId);

  if (!hasSupabaseAdminConfig()) {
    const current = memoryCounters.get(`${provider}:${period}`) ?? 0;
    return current < policy.limit;
  }

  try {
    const admin = createAdminClient();
    const { data } = await admin
      .from('api_usage')
      .select('count, quota_limit')
      .eq('provider', provider)
      .eq('period', period)
      .maybeSingle();

    if (!data) return true;
    return data.count < (data.quota_limit ?? policy.limit);
  } catch {
    return true;
  }
}
