import { generateText, Output } from 'ai';
import { runWithModelFallback } from '@/lib/ai/modelRouter';
import { rerankResultSchema } from '@/lib/ai/schemas';
import type { RetrievedChunk } from '@/lib/rag/retriever';

export async function rerankChunks(params: {
  question: string;
  chunks: RetrievedChunk[];
  keepCount?: number;
}): Promise<RetrievedChunk[]> {
  const keepCount = params.keepCount ?? 6;
  const enabled = process.env.ENABLE_LLM_RERANK !== 'false';

  if (!enabled || params.chunks.length <= keepCount) {
    return params.chunks.slice(0, keepCount);
  }

  // Keep procedure neighbors paired smoothly by reranking primary candidates first
  const candidates = params.chunks.slice(0, 15);
  const passageList = candidates
    .map(
      (c, idx) =>
        `[${idx}] (Page ${c.page_start}, ${c.section_path ?? 'General'}, ${c.chunk_type}): ${c.content.slice(0, 550)}`
    )
    .join('\n\n');

  try {
    const { result } = await runWithModelFallback('utility', async ({ model }) => {
      const res = await generateText({
        model,
        output: Output.object({ schema: rerankResultSchema }),
        prompt: [
          'Score the relevance (0 to 10) of each manual passage for answering the user question.',
          `Question: ${params.question}`,
          '',
          passageList,
        ].join('\n'),
      });
      return res.output;
    });

    const ordered = result.ranked_indices
      .filter((item) => item.index >= 0 && item.index < candidates.length)
      .sort((a, b) => b.relevance - a.relevance)
      .map((item) => candidates[item.index]);

    // Deduplicate and backfill if LLM returned fewer items
    const seen = new Set<string>();
    const out: RetrievedChunk[] = [];
    for (const c of [...ordered, ...candidates]) {
      if (!seen.has(c.chunk_id)) {
        seen.add(c.chunk_id);
        out.push(c);
      }
      if (out.length >= keepCount) break;
    }
    return out;
  } catch (err) {
    console.warn('[rerank] Falling back to RRF order:', err);
    return params.chunks.slice(0, keepCount);
  }
}
