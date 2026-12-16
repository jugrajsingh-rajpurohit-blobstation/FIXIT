import { NextResponse } from "next/server";
import {
  env,
  hasGeminiConfig,
  hasSupabaseConfig,
  hasSupabaseAdminConfig,
} from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET() {
  const supabaseAdmin = hasSupabaseAdminConfig();

  // Real DB query so this endpoint doubles as the Vercel cron keep-alive —
  // free-tier Supabase projects auto-pause after ~7 days without activity.
  let dbReachable = false;
  if (supabaseAdmin) {
    try {
      const { error } = await createAdminClient()
        .from("sections")
        .select("id", { count: "exact", head: true });
      dbReachable = !error;
    } catch {
      dbReachable = false;
    }
  }

  return NextResponse.json({
    ok: true,
    dbReachable,
    services: {
      supabase: hasSupabaseConfig(),
      supabaseAdmin,
      gemini: hasGeminiConfig(),
      tavily: Boolean(env.tavilyApiKey),
      serper: Boolean(env.serperApiKey),
      googlePse: Boolean(env.googlePseApiKey && env.googlePseCx),
      ebay: Boolean(env.ebayClientId && env.ebayClientSecret),
      youtube: Boolean(env.youtubeApiKey),
      groqFallback: Boolean(env.groqApiKey),
      openRouterFallback: Boolean(env.openRouterApiKey),
      inngest: Boolean(env.inngestEventKey && env.inngestSigningKey),
    },
  });
}
