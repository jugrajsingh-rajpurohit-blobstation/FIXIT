import { NextResponse } from "next/server";
import {
  env,
  hasGeminiConfig,
  hasSupabaseConfig,
  hasSupabaseAdminConfig,
} from "@/lib/env";

export async function GET() {
  return NextResponse.json({
    ok: true,
    services: {
      supabase: hasSupabaseConfig(),
      supabaseAdmin: hasSupabaseAdminConfig(),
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
