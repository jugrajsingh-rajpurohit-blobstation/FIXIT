export const env = {
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
  geminiApiKey: process.env.GOOGLE_GENERATIVE_AI_API_KEY ?? "",
  tavilyApiKey: process.env.TAVILY_API_KEY ?? "",
  serperApiKey: process.env.SERPER_API_KEY ?? "",
  googlePseApiKey: process.env.GOOGLE_PSE_API_KEY ?? "",
  googlePseCx: process.env.GOOGLE_PSE_CX ?? "",
  ebayClientId: process.env.EBAY_CLIENT_ID ?? "",
  ebayClientSecret: process.env.EBAY_CLIENT_SECRET ?? "",
  youtubeApiKey: process.env.YOUTUBE_API_KEY ?? "",
  groqApiKey: process.env.GROQ_API_KEY ?? "",
  openRouterApiKey: process.env.OPENROUTER_API_KEY ?? "",
  inngestEventKey: process.env.INNGEST_EVENT_KEY ?? "",
  inngestSigningKey: process.env.INNGEST_SIGNING_KEY ?? "",
  appUrl: process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
};

export function hasSupabaseConfig(): boolean {
  return Boolean(env.supabaseUrl && env.supabaseAnonKey);
}

export function hasSupabaseAdminConfig(): boolean {
  return Boolean(env.supabaseUrl && env.supabaseServiceRoleKey);
}

export function hasGeminiConfig(): boolean {
  return Boolean(env.geminiApiKey);
}

export const STARTER_SECTIONS = [
  {
    name: "Home Appliances",
    icon: "washing-machine",
    description: "Washers, dryers, refrigerators, dishwashers, microwaves",
  },
  {
    name: "Garage & Tools",
    icon: "wrench",
    description:
      "Power tools, lawnmowers, garage door openers, air compressors",
  },
  {
    name: "HVAC & Fans",
    icon: "fan",
    description:
      "Ceiling fans, air conditioners, furnaces, thermostats, heaters",
  },
  {
    name: "Electronics",
    icon: "cpu",
    description: "TVs, routers, audio receivers, printers, smart home devices",
  },
] as const;
