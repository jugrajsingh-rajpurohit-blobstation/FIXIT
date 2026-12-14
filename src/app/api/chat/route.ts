import { NextResponse } from "next/server";
import { getWorkspaceContext } from "@/lib/db/workshop";
import { analyzeAndRewriteQuery } from "@/lib/rag/rewrite";
import { retrieveHybridChunks } from "@/lib/rag/retriever";
import { rerankChunks } from "@/lib/rag/rerank";
import { generateGroundedSolution } from "@/lib/ai/agent";
import { retrieveWebTroubleshooting } from "@/lib/web/troubleshoot";
import { consumeQuota } from "@/lib/search/quotaGuard";
import { hasGeminiConfig } from "@/lib/env";
import type { MessageAttachment } from "@/types/database";

export const maxDuration = 60;

export async function POST(req: Request) {
  const startedAt = Date.now();
  const { supabase, user } = await getWorkspaceContext();
  if (!supabase || !user) {
    return NextResponse.json(
      { error: "Database not configured" },
      { status: 503 },
    );
  }

  if (!hasGeminiConfig()) {
    return NextResponse.json(
      { error: "GOOGLE_GENERATIVE_AI_API_KEY is not configured." },
      { status: 503 },
    );
  }

  const quota = await consumeQuota("chat_user_daily", 1, user.id);
  if (!quota.allowed) {
    return NextResponse.json(
      { error: "Daily question limit reached. Please try again tomorrow." },
      { status: 429 },
    );
  }

  // Support both JSON and multipart/form-data (for diagnostic photo attachments)
  let deviceId = "";
  let conversationId: string | null = null;
  let question = "";
  let useInternetMode: "auto" | "always" | "manual_only" = "auto";
  const imageFiles: File[] = [];

  const contentType = req.headers.get("content-type") ?? "";
  if (contentType.includes("multipart/form-data")) {
    const fd = await req.formData();
    deviceId = String(fd.get("deviceId") ?? "").trim();
    const convVal = String(fd.get("conversationId") ?? "").trim();
    conversationId = convVal || null;
    question = String(fd.get("message") ?? "").trim();
    const modeVal = String(fd.get("useInternet") ?? "auto");
    if (
      modeVal === "always" ||
      modeVal === "manual_only" ||
      modeVal === "auto"
    ) {
      useInternetMode = modeVal;
    }
    const maybeImg = fd.get("image");
    if (maybeImg instanceof File && maybeImg.size > 0) {
      imageFiles.push(maybeImg);
    }
  } else {
    const body = (await req.json().catch(() => null)) as {
      deviceId?: string;
      conversationId?: string;
      message?: string;
      useInternet?: "auto" | "always" | "manual_only";
    } | null;
    deviceId = body?.deviceId?.trim() ?? "";
    conversationId = body?.conversationId?.trim() || null;
    question = body?.message?.trim() ?? "";
    if (body?.useInternet) useInternetMode = body.useInternet;
  }

  if (!deviceId || !question) {
    return NextResponse.json(
      { error: "Both deviceId and message are required." },
      { status: 400 },
    );
  }

  // Load device and ready manuals
  const [{ data: device }, { data: manuals }] = await Promise.all([
    supabase
      .from("devices")
      .select("*")
      .eq("id", deviceId)
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("manuals")
      .select("id, status, title")
      .eq("device_id", deviceId)
      .eq("user_id", user.id),
  ]);

  if (!device) {
    return NextResponse.json({ error: "Device not found" }, { status: 404 });
  }

  // Create or verify conversation thread
  if (!conversationId) {
    const { data: createdConv, error: convErr } = await supabase
      .from("conversations")
      .insert({
        device_id: device.id,
        user_id: user.id,
        title: question.slice(0, 80),
        status: "open",
      })
      .select()
      .single();

    if (convErr || !createdConv) {
      return NextResponse.json(
        { error: convErr?.message ?? "Failed to create conversation" },
        { status: 500 },
      );
    }
    conversationId = createdConv.id;
  }

  // Load recent conversation turns for condensation
  const { data: priorMessages } = await supabase
    .from("messages")
    .select("role, content_markdown")
    .eq("conversation_id", conversationId)
    .eq("user_id", user.id)
    .order("created_at", { ascending: true })
    .limit(12);

  const recentTurns = (priorMessages ?? [])
    .filter((m) => m.role === "user" || m.role === "assistant")
    .map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.content_markdown,
    }));

  // Prepare optional image bytes + attachments metadata
  const attachments: MessageAttachment[] = [];
  const imagePayloads: Array<{ bytes: Uint8Array; mediaType: string }> = [];
  for (const img of imageFiles) {
    if (img.size <= 10 * 1024 * 1024) {
      const bytes = new Uint8Array(await img.arrayBuffer());
      imagePayloads.push({ bytes, mediaType: img.type || "image/jpeg" });
      attachments.push({
        type: "image",
        name: img.name,
        mime_type: img.type,
      });
    }
  }

  // Persist user message immediately
  const { data: userMessage, error: userMsgErr } = await supabase
    .from("messages")
    .insert({
      conversation_id: conversationId,
      user_id: user.id,
      role: "user",
      content_markdown: question,
      attachments,
    })
    .select()
    .single();

  if (userMsgErr || !userMessage) {
    return NextResponse.json(
      { error: userMsgErr?.message ?? "Failed to save user message" },
      { status: 500 },
    );
  }

  try {
    // 1. Condense & rewrite query
    const analysis = await analyzeAndRewriteQuery({
      question,
      recentTurns,
      brand: device.brand,
      model: device.model_number,
      productType: device.category,
    });

    // 2. Hybrid manual retrieval if at least one manual is ready
    const hasReadyManual = (manuals ?? []).some((m) => m.status === "ready");
    let selectedChunks: Awaited<ReturnType<typeof rerankChunks>> = [];
    let retrievalSufficient = false;
    let rawTopScore = 0;

    if (hasReadyManual) {
      const retrieval = await retrieveHybridChunks({
        deviceId: device.id,
        analysis,
        userId: user.id,
        limit: 15,
      });
      rawTopScore = retrieval.topScore;
      retrievalSufficient = retrieval.sufficient;
      selectedChunks = await rerankChunks({
        question: analysis.standalone_question,
        chunks: retrieval.chunks,
        keepCount: 6,
      });
    }

    // 3. Determine whether to fetch live internet troubleshooting context
    const asksRepairOrExternal =
      /\b(repair|fix|replace|broken|fault|error|humming|leaking|won't|not working|part|capacitor|pump|motor|bearing)\b/i.test(
        analysis.standalone_question,
      );

    const shouldSearchWeb =
      useInternetMode === "always" ||
      (useInternetMode === "auto" &&
        (!hasReadyManual || !retrievalSufficient || asksRepairOrExternal));

    const webPassages = shouldSearchWeb
      ? await retrieveWebTroubleshooting({
          question: analysis.standalone_question,
          brand: device.brand,
          model: device.model_number,
          category: device.category,
          userId: user.id,
        })
      : [];

    // 4. Generate grounded structured + markdown answer
    const generated = await generateGroundedSolution({
      question: analysis.standalone_question,
      device,
      manualChunks: selectedChunks,
      webPassages,
      recentTurns,
      imageAttachments: imagePayloads,
      userId: user.id,
    });

    // 5. Save assistant message
    const { data: assistantMessage, error: asstErr } = await supabase
      .from("messages")
      .insert({
        conversation_id: conversationId,
        user_id: user.id,
        role: "assistant",
        content_markdown: generated.markdownSummary,
        structured_solution: generated.solution,
        sources: generated.sources,
      })
      .select()
      .single();

    if (asstErr || !assistantMessage) {
      throw new Error(asstErr?.message ?? "Failed to save assistant reply");
    }

    // Update conversation timestamp & summary if missing
    await supabase
      .from("conversations")
      .update({
        updated_at: new Date().toISOString(),
        issue_summary: generated.solution.diagnosis_summary[0]?.cause ?? null,
      })
      .eq("id", conversationId)
      .eq("user_id", user.id);

    // 6. Write retrieval log for debugging & RAG observability
    await supabase.from("retrieval_logs").insert({
      message_id: assistantMessage.id,
      user_id: user.id,
      original_query: question,
      rewritten_queries: analysis.search_variants,
      chunk_ids: selectedChunks.map((c) => c.chunk_id),
      scores: {
        top_rrf_score: rawTopScore,
        sufficient: retrievalSufficient,
        chunk_scores: selectedChunks.map((c) => ({
          id: c.chunk_id,
          page: c.page_start,
          rrf: c.rrf_score,
        })),
      },
      used_web: webPassages.length > 0,
      latency_ms: Date.now() - startedAt,
    });

    return NextResponse.json({
      conversationId,
      userMessage,
      assistantMessage,
      retrievalMeta: {
        hasReadyManual,
        manualChunksUsed: selectedChunks.length,
        webSourcesUsed: webPassages.length,
        modelUsed: generated.modelUsed,
        latencyMs: Date.now() - startedAt,
      },
    });
  } catch (err) {
    console.error("[/api/chat] Error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to answer question.",
        conversationId,
      },
      { status: 500 },
    );
  }
}
