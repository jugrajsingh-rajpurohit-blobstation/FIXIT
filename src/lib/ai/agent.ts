import { generateText, Output } from "ai";
import { runWithModelFallback } from "@/lib/ai/modelRouter";
import {
  structuredSolutionSchema,
  type StructuredSolutionOutput,
} from "@/lib/ai/schemas";
import type { RetrievedChunk } from "@/lib/rag/retriever";
import type { CitationSource } from "@/types/database";
import { consumeQuota } from "@/lib/search/quotaGuard";

export interface WebContextPassage {
  title: string;
  url: string;
  domain: string;
  content: string;
  sourceKind: "web" | "ifixit";
}

export function buildSolutionSystemPrompt(): string {
  return [
    "You are FixIt, an expert appliance, garage equipment, HVAC, and electronics repair assistant.",
    "Follow these strict grounding and safety rules:",
    "1. MANUAL FIRST: Use ONLY the provided manual passages for model-specific specs (voltage, torque, dimensions, capacity, button sequences, and exact error code meanings). Cite pages like [Manual p.14] and set cited_page to the integer page number.",
    '2. CLEAR SEPARATION: If a repair detail or disassembly procedure is NOT in the uploaded manual passages, explicitly list it in `not_in_manual`, mark those steps with source="web", "ifixit", or "advisory", and cite [Web: domain] or [iFixit]. Never pretend an online fix came from the owner manual.',
    "3. SAFETY FIRST: Always include clear `safety_warnings` before any electrical, water-supply, gas, spring-tension, or sharp mechanical work (e.g., unplug power, shut off water valve, discharge capacitor).",
    "4. RISK THRESHOLD: Set `recommend_professional: true` with a clear `professional_reason` if the issue involves sealed refrigerant lines, gas valves/burners, mains breaker panels, microwave high-voltage transformers/capacitors, or structural load hazards.",
    '5. VISUALS: Populate `visual_type` and `visual_spec` accurately for every step so the step-by-step animated SVG player can render each action. Also provide a concise valid `mermaid_flowchart` (using `flowchart TD` with quoted labels like `A["Check Power"]` and NO HTML tags).',
    "6. PARTS: Populate `needed_parts` with specific part names and OEM numbers when mentioned in the manual or web context.",
  ].join("\n");
}

export async function generateGroundedSolution(params: {
  question: string;
  device: {
    name: string;
    brand?: string | null;
    model_number?: string | null;
    category?: string | null;
  };
  manualChunks: RetrievedChunk[];
  webPassages: WebContextPassage[];
  recentTurns: Array<{ role: "user" | "assistant"; content: string }>;
  imageAttachments?: Array<{ bytes: Uint8Array; mediaType: string }>;
  userId?: string;
}): Promise<{
  solution: StructuredSolutionOutput;
  markdownSummary: string;
  sources: CitationSource[];
  modelUsed: string;
}> {
  const quota = await consumeQuota("gemini_chat", 1, params.userId);
  if (!quota.allowed) {
    throw new Error(
      "Daily AI question quota reached. Please try again tomorrow.",
    );
  }

  const manualContext =
    params.manualChunks.length > 0
      ? params.manualChunks
          .map(
            (c) =>
              `[Manual p.${c.page_start}${c.page_end > c.page_start ? `-${c.page_end}` : ""} | ${c.section_path ?? "General"} | ${c.chunk_type}]\n${c.content}`,
          )
          .join("\n\n---\n\n")
      : "NO UPLOADED MANUAL PASSAGES AVAILABLE FOR THIS QUERY.";

  const webContext =
    params.webPassages.length > 0
      ? params.webPassages
          .map(
            (w) =>
              `[${w.sourceKind === "ifixit" ? "iFixit" : "Web"}: ${w.domain} | ${w.title} | ${w.url}]\n${w.content}`,
          )
          .join("\n\n---\n\n")
      : "NO WEB PASSAGES RETRIEVED.";

  const historyStr = params.recentTurns
    .slice(-4)
    .map((t) => `${t.role.toUpperCase()}: ${t.content.slice(0, 500)}`)
    .join("\n");

  const textPrompt = [
    `Device: ${params.device.name}`,
    `Brand/Model: ${[params.device.brand, params.device.model_number, params.device.category].filter(Boolean).join(" • ") || "Not specified"}`,
    historyStr ? `\nRecent History:\n${historyStr}` : "",
    `\n=== UPLOADED MANUAL CONTEXT ===\n${manualContext}`,
    `\n=== INTERNET & REPAIR CONTEXT ===\n${webContext}`,
    `\n=== USER QUESTION ===\n${params.question}`,
  ]
    .filter(Boolean)
    .join("\n");

  const hasImages = (params.imageAttachments?.length ?? 0) > 0;

  const userContent: Array<
    | { type: "text"; text: string }
    | { type: "image"; image: Uint8Array; mediaType: string }
  > = [{ type: "text", text: textPrompt }];

  for (const img of params.imageAttachments ?? []) {
    userContent.push({
      type: "image",
      image: img.bytes,
      mediaType: img.mediaType,
    });
  }

  const { result: solution, modelId } = await runWithModelFallback(
    "answer",
    async ({ model }) => {
      const res = await generateText({
        model,
        system: buildSolutionSystemPrompt(),
        output: Output.object({ schema: structuredSolutionSchema }),
        messages: [{ role: "user", content: userContent }],
      });
      return res.output;
    },
    { requireVision: hasImages },
  );

  const sources: CitationSource[] = [
    ...params.manualChunks.map((c) => ({
      kind: "manual" as const,
      label: `Manual p.${c.page_start}`,
      manual_id: c.manual_id,
      page_start: c.page_start,
      page_end: c.page_end,
      section_path: c.section_path,
      snippet: c.content.slice(0, 220),
    })),
    ...params.webPassages.map((w) => ({
      kind: w.sourceKind,
      label: w.title,
      url: w.url,
      domain: w.domain,
      snippet: w.content.slice(0, 220),
    })),
  ];

  const markdownSummary = formatSolutionAsMarkdown(solution);

  return {
    solution,
    markdownSummary,
    sources,
    modelUsed: modelId,
  };
}

export function formatSolutionAsMarkdown(s: StructuredSolutionOutput): string {
  const lines: string[] = [];

  if (s.safety_warnings.length > 0) {
    lines.push("### Safety First");
    for (const w of s.safety_warnings) {
      lines.push(`- **Warning:** ${w}`);
    }
    lines.push("");
  }

  if (s.recommend_professional && s.professional_reason) {
    lines.push(`> **Technician Advisory:** ${s.professional_reason}\n`);
  }

  if (s.diagnosis_summary.length > 0) {
    lines.push("### Likely Causes");
    for (const d of s.diagnosis_summary) {
      lines.push(
        `- **${d.cause}** (${d.likelihood} likelihood): ${d.explanation}`,
      );
    }
    lines.push("");
  }

  if (s.tools_required.length > 0) {
    lines.push(`**Tools needed:** ${s.tools_required.join(", ")}\n`);
  }

  if (s.steps.length > 0) {
    lines.push("### Step-by-Step Resolution");
    for (const step of s.steps) {
      const cite = step.citation ? ` *${step.citation}*` : "";
      lines.push(
        `${step.step_number}. **${step.title}**${cite} — ${step.instruction}`,
      );
    }
    lines.push("");
  }

  if (s.not_in_manual.length > 0) {
    lines.push("### Gaps Not Found in Uploaded Manual");
    for (const gap of s.not_in_manual) {
      lines.push(`- ${gap}`);
    }
  }

  return lines.join("\n").trim();
}
