import { createAdminClient } from '@/lib/supabase/admin';
import type { ChunkType } from '@/types/database';
import type { QueryAnalysis } from '@/lib/ai/schemas';
import { embedQuery } from '@/lib/rag/embed';

export interface RetrievedChunk {
  chunk_id: string;
  manual_id: string;
  chunk_index: number;
  content: string;
  page_start: number;
  page_end: number;
  section_path: string | null;
  chunk_type: ChunkType;
  image_refs: string[];
  rrf_score: number;
  vector_rank: number | null;
  fts_rank: number | null;
  is_neighbor?: boolean;
}

export interface HybridRetrievalResult {
  chunks: RetrievedChunk[];
  topScore: number;
  sufficient: boolean;
}

export async function retrieveHybridChunks(params: {
  deviceId: string;
  analysis: QueryAnalysis;
  userId?: string;
  useAdminClient?: boolean; // helpful for eval script
  limit?: number;
}): Promise<HybridRetrievalResult> {
  const client = createAdminClient();

  const variants = params.analysis.search_variants.slice(0, 3);
  const aggregated = new Map<
    string,
    { chunk: RetrievedChunk; score: number }
  >();

  // Embed and query each variant (sequentially or small promise list)
  for (const variant of variants) {
    const queryVec = await embedQuery(variant, params.userId);
    const { data, error } = await client.rpc('match_manual_chunks', {
      query_embedding: JSON.stringify(queryVec),
      query_text: variant,
      match_device_id: params.deviceId,
      match_count: 20,
    });

    if (error) {
      console.warn('[retriever] match_manual_chunks error:', error.message);
      continue;
    }

    const rows = (data ?? []) as RetrievedChunk[];
    for (let rank = 0; rank < rows.length; rank++) {
      const row = rows[rank];
      let boost = 1.0;

      if (
        params.analysis.error_codes.length > 0 &&
        row.chunk_type === 'error_code'
      ) {
        boost += 0.25;
      }
      if (params.analysis.is_how_to && row.chunk_type === 'procedure') {
        boost += 0.15;
      }

      // Combine variant RRF scores cleanly
      const variantScore = (row.rrf_score + 1 / (60 + rank + 1)) * boost;
      const existing = aggregated.get(row.chunk_id);
      if (existing) {
        existing.score += variantScore;
      } else {
        aggregated.set(row.chunk_id, {
          chunk: {
            ...row,
            image_refs: Array.isArray(row.image_refs) ? row.image_refs : [],
          },
          score: variantScore,
        });
      }
    }
  }

  const ranked = Array.from(aggregated.values())
    .sort((a, b) => b.score - a.score)
    .map((entry) => ({
      ...entry.chunk,
      rrf_score: entry.score,
    }));

  const topK = ranked.slice(0, params.limit ?? 15);

  // Neighbor expansion for procedure chunks (±1 chunk_index in same manual)
  const procedureSeeds = topK.filter((c) => c.chunk_type === 'procedure').slice(0, 4);
  const expandedMap = new Map<string, RetrievedChunk>();
  for (const c of topK) {
    expandedMap.set(c.chunk_id, c);
  }

  if (procedureSeeds.length > 0) {
    const manualGroups = new Map<string, Set<number>>();
    for (const seed of procedureSeeds) {
      if (!manualGroups.has(seed.manual_id)) {
        manualGroups.set(seed.manual_id, new Set());
      }
      const set = manualGroups.get(seed.manual_id)!;
      if (seed.chunk_index > 0) set.add(seed.chunk_index - 1);
      set.add(seed.chunk_index + 1);
    }

    for (const [manualId, indices] of manualGroups.entries()) {
      const { data: neighbors } = await client
        .from('manual_chunks')
        .select(
          'id, manual_id, chunk_index, content, page_start, page_end, section_path, chunk_type, image_refs'
        )
        .eq('manual_id', manualId)
        .in('chunk_index', Array.from(indices));

      for (const n of neighbors ?? []) {
        if (!expandedMap.has(n.id)) {
          expandedMap.set(n.id, {
            chunk_id: n.id,
            manual_id: n.manual_id,
            chunk_index: n.chunk_index,
            content: n.content,
            page_start: n.page_start,
            page_end: n.page_end,
            section_path: n.section_path,
            chunk_type: n.chunk_type as ChunkType,
            image_refs: Array.isArray(n.image_refs) ? n.image_refs : [],
            rrf_score: 0.01,
            vector_rank: null,
            fts_rank: null,
            is_neighbor: true,
          });
        }
      }
    }
  }

  const finalChunks = Array.from(expandedMap.values());
  const topScore = ranked[0]?.rrf_score ?? 0;

  // Heuristic sufficiency threshold: strong RRF + at least one lexical or multi-variant match
  const hasLexicalHit = ranked.slice(0, 5).some((c) => c.fts_rank !== null);
  const sufficient = finalChunks.length > 0 && (topScore >= 0.025 || hasLexicalHit);

  return {
    chunks: finalChunks,
    topScore,
    sufficient,
  };
}
