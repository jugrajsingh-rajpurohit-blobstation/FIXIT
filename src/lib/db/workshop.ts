import { createAdminClient } from "@/lib/supabase/admin";
import {
  STARTER_SECTIONS,
  hasSupabaseAdminConfig,
  hasSupabaseConfig,
} from "@/lib/env";
import type {
  ConversationRecord,
  DeviceRecord,
  ManualCandidateRecord,
  ManualRecord,
  MessageRecord,
  SavedPartRecord,
  SectionRecord,
} from "@/types/database";

export const DEFAULT_WORKSPACE_USER_ID = "00000000-0000-0000-0000-000000000001";

export interface SectionWithStats extends SectionRecord {
  device_count: number;
  manual_count: number;
  open_issue_count: number;
}

export async function getWorkspaceContext() {
  if (!hasSupabaseAdminConfig()) {
    return { supabase: null, user: null };
  }
  return {
    supabase: createAdminClient(),
    user: { id: DEFAULT_WORKSPACE_USER_ID },
  };
}

// The dashboard layout calls this on every navigation; cache per server
// instance so we don't pay two extra Supabase round trips each time.
const DB_READY_TTL_MS = 60_000;
let dbReadyCache: {
  result: { tablesReady: boolean; bucketReady: boolean; error: string | null };
  expiresAt: number;
} | null = null;

export async function checkDatabaseReady(): Promise<{
  tablesReady: boolean;
  bucketReady: boolean;
  error: string | null;
}> {
  if (dbReadyCache && dbReadyCache.expiresAt > Date.now()) {
    return dbReadyCache.result;
  }
  const result = await checkDatabaseReadyUncached();
  dbReadyCache = { result, expiresAt: Date.now() + DB_READY_TTL_MS };
  return result;
}

async function checkDatabaseReadyUncached(): Promise<{
  tablesReady: boolean;
  bucketReady: boolean;
  error: string | null;
}> {
  if (!hasSupabaseAdminConfig() && !hasSupabaseConfig()) {
    return {
      tablesReady: false,
      bucketReady: false,
      error: "Supabase environment variables are missing",
    };
  }

  try {
    const admin = createAdminClient();
    const { error: tableErr } = await admin
      .from("sections")
      .select("id")
      .limit(1);

    let bucketReady = false;
    const { data: buckets } = await admin.storage.listBuckets();
    bucketReady = (buckets ?? []).some((b) => b.id === "manuals");
    if (!bucketReady && !tableErr) {
      const { error: createErr } = await admin.storage.createBucket("manuals", {
        public: false,
        fileSizeLimit: 26214400,
        allowedMimeTypes: [
          "application/pdf",
          "image/jpeg",
          "image/png",
          "image/webp",
        ],
      });
      if (!createErr) bucketReady = true;
    }

    return {
      tablesReady: !tableErr,
      bucketReady,
      error: tableErr ? tableErr.message : null,
    };
  } catch (err) {
    return {
      tablesReady: false,
      bucketReady: false,
      error: err instanceof Error ? err.message : "Database check failed",
    };
  }
}

let starterSectionsEnsured = false;

export async function ensureStarterSections(
  userId = DEFAULT_WORKSPACE_USER_ID,
): Promise<void> {
  if (starterSectionsEnsured) return;
  const admin = createAdminClient();
  const { count, error } = await admin
    .from("sections")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId);

  if (error || (count ?? 0) > 0) {
    starterSectionsEnsured = true;
    return;
  }

  const { error: insertErr } = await admin.from("sections").insert(
    STARTER_SECTIONS.map((s) => ({
      user_id: userId,
      name: s.name,
      icon: s.icon,
      description: s.description,
    })),
  );
  if (!insertErr) starterSectionsEnsured = true;
}

export async function listSectionsWithStats(
  userId = DEFAULT_WORKSPACE_USER_ID,
): Promise<SectionWithStats[]> {
  await ensureStarterSections(userId);
  const admin = createAdminClient();

  const [
    { data: sections },
    { data: devices },
    { data: manuals },
    { data: convs },
  ] = await Promise.all([
    admin
      .from("sections")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: true }),
    admin.from("devices").select("id, section_id").eq("user_id", userId),
    admin.from("manuals").select("id, device_id").eq("user_id", userId),
    admin
      .from("conversations")
      .select("id, device_id, status")
      .eq("user_id", userId),
  ]);

  const deviceSectionMap = new Map<string, string>();
  const deviceCounts = new Map<string, number>();
  for (const d of devices ?? []) {
    deviceSectionMap.set(d.id, d.section_id);
    deviceCounts.set(d.section_id, (deviceCounts.get(d.section_id) ?? 0) + 1);
  }

  const manualCounts = new Map<string, number>();
  for (const m of manuals ?? []) {
    const secId = deviceSectionMap.get(m.device_id);
    if (secId) manualCounts.set(secId, (manualCounts.get(secId) ?? 0) + 1);
  }

  const openIssueCounts = new Map<string, number>();
  for (const c of convs ?? []) {
    if (c.status === "open") {
      const secId = deviceSectionMap.get(c.device_id);
      if (secId)
        openIssueCounts.set(secId, (openIssueCounts.get(secId) ?? 0) + 1);
    }
  }

  return ((sections ?? []) as SectionRecord[]).map((sec) => ({
    ...sec,
    device_count: deviceCounts.get(sec.id) ?? 0,
    manual_count: manualCounts.get(sec.id) ?? 0,
    open_issue_count: openIssueCounts.get(sec.id) ?? 0,
  }));
}

export async function getSectionDetails(
  sectionId: string,
  userId = DEFAULT_WORKSPACE_USER_ID,
) {
  const admin = createAdminClient();
  const [{ data: section }, { data: devices }] = await Promise.all([
    admin
      .from("sections")
      .select("*")
      .eq("id", sectionId)
      .eq("user_id", userId)
      .maybeSingle(),
    admin
      .from("devices")
      .select("*")
      .eq("section_id", sectionId)
      .eq("user_id", userId)
      .order("created_at", { ascending: false }),
  ]);

  if (!section) return null;

  const deviceIds = (devices ?? []).map((d) => d.id);
  const [{ data: manuals }, { data: conversations }] =
    deviceIds.length > 0
      ? await Promise.all([
        admin
          .from("manuals")
          .select("id, device_id, status, title")
          .in("device_id", deviceIds),
        admin
          .from("conversations")
          .select("id, device_id, status, title, updated_at")
          .in("device_id", deviceIds),
      ])
      : [{ data: [] }, { data: [] }];

  return {
    section: section as SectionRecord,
    devices: (devices ?? []) as DeviceRecord[],
    manuals: (manuals ?? []) as Pick<
      ManualRecord,
      "id" | "device_id" | "status" | "title"
    >[],
    conversations: (conversations ?? []) as Pick<
      ConversationRecord,
      "id" | "device_id" | "status" | "title" | "updated_at"
    >[],
  };
}

export interface TourTarget {
  sectionId: string | null;
  deviceId: string | null;
}

export async function getFeaturedTourTarget(
  userId = DEFAULT_WORKSPACE_USER_ID,
): Promise<TourTarget> {
  if (!hasSupabaseAdminConfig()) {
    return { sectionId: null, deviceId: null };
  }

  try {
    const admin = createAdminClient();
    const [{ data: devices }, { data: manuals }, { data: convs }, { data: sections }] =
      await Promise.all([
        admin
          .from("devices")
          .select("id, section_id")
          .eq("user_id", userId)
          .order("created_at", { ascending: false }),
        admin
          .from("manuals")
          .select("device_id, storage_path, status")
          .eq("user_id", userId),
        admin.from("conversations").select("device_id").eq("user_id", userId),
        admin
          .from("sections")
          .select("id")
          .eq("user_id", userId)
          .order("created_at", { ascending: true })
          .limit(1),
      ]);

    if (!devices || devices.length === 0) {
      return {
        sectionId: sections?.[0]?.id ?? null,
        deviceId: null,
      };
    }

    const scoreMap = new Map<string, number>();
    for (const m of manuals ?? []) {
      const bonus =
        m.status === "ready" && m.storage_path ? 4 : m.storage_path ? 3 : 2;
      scoreMap.set(m.device_id, (scoreMap.get(m.device_id) ?? 0) + bonus);
    }
    for (const c of convs ?? []) {
      scoreMap.set(c.device_id, (scoreMap.get(c.device_id) ?? 0) + 2);
    }

    let best = devices[0];
    let bestScore = scoreMap.get(best.id) ?? 0;
    for (const d of devices) {
      const s = scoreMap.get(d.id) ?? 0;
      if (s > bestScore) {
        best = d;
        bestScore = s;
      }
    }

    return {
      sectionId: best.section_id,
      deviceId: best.id,
    };
  } catch {
    return { sectionId: null, deviceId: null };
  }
}

export async function getDeviceWorkspaceData(
  deviceId: string,
  userId = DEFAULT_WORKSPACE_USER_ID,
) {
  const admin = createAdminClient();
  const { data: device } = await admin
    .from("devices")
    .select("*")
    .eq("id", deviceId)
    .eq("user_id", userId)
    .maybeSingle();

  if (!device) return null;

  const [
    { data: section },
    { data: manuals },
    { data: candidates },
    { data: conversations },
    { data: savedParts },
  ] = await Promise.all([
    admin
      .from("sections")
      .select("*")
      .eq("id", device.section_id)
      .maybeSingle(),
    admin
      .from("manuals")
      .select("*")
      .eq("device_id", deviceId)
      .eq("user_id", userId)
      .order("created_at", { ascending: false }),
    admin
      .from("manual_candidates")
      .select("*")
      .eq("device_id", deviceId)
      .eq("user_id", userId)
      .order("heuristic_score", { ascending: false }),
    admin
      .from("conversations")
      .select("*")
      .eq("device_id", deviceId)
      .eq("user_id", userId)
      .order("updated_at", { ascending: false }),
    admin
      .from("saved_parts")
      .select("*")
      .eq("device_id", deviceId)
      .eq("user_id", userId)
      .order("created_at", { ascending: false }),
  ]);

  const convIds = (conversations ?? []).map((c) => c.id);
  const { data: messages } =
    convIds.length > 0
      ? await admin
        .from("messages")
        .select("*")
        .in("conversation_id", convIds)
        .order("created_at", { ascending: true })
      : { data: [] };

  return {
    device: device as DeviceRecord,
    section: section as SectionRecord | null,
    manuals: (manuals ?? []) as ManualRecord[],
    candidates: (candidates ?? []) as ManualCandidateRecord[],
    conversations: (conversations ?? []) as ConversationRecord[],
    messages: (messages ?? []) as MessageRecord[],
    savedParts: (savedParts ?? []) as SavedPartRecord[],
  };
}
