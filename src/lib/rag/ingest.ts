import { createAdminClient } from '@/lib/supabase/admin';
import {
  EMBEDDING_DIMS,
  GEMINI_EMBEDDING_MODEL,
} from '@/lib/ai/modelRouter';
import { extractPdfPages } from '@/lib/pdf/extract';
import { ocrScannedPages } from '@/lib/pdf/ocr';
import { extractDocumentProfile } from '@/lib/pdf/profile';
import {
  buildEmbeddingInput,
  chunkManualPages,
  type ManualChunkDraft,
} from '@/lib/rag/chunker';
import { embedDocuments } from '@/lib/rag/embed';

// Clears prior chunk rows (re-index) before progressive per-batch inserts.
export async function prepareChunkCommit(manualId: string) {
  const admin = createAdminClient();
  await admin.from('manual_chunks').delete().eq('manual_id', manualId);
}

export async function insertChunkSlice(params: {
  manualId: string;
  deviceId: string;
  userId: string;
  chunks: ManualChunkDraft[];
  vectors: number[][];
}) {
  const admin = createAdminClient();
  const rows = params.chunks.map((c, i) => ({
    manual_id: params.manualId,
    device_id: params.deviceId,
    user_id: params.userId,
    chunk_index: c.chunk_index,
    page_start: c.page_start,
    page_end: c.page_end,
    section_path: c.section_path,
    chunk_type: c.chunk_type,
    content: c.content,
    token_count: c.token_count,
    image_refs: c.image_refs,
    embedding: JSON.stringify(params.vectors[i]),
  }));

  const { error } = await admin.from('manual_chunks').insert(rows);
  if (error) {
    throw new Error(`Failed inserting chunks: ${error.message}`);
  }
}

export async function finalizeManual(params: {
  manualId: string;
  chunkCount: number;
  pageCount: number;
  ocrPageCount: number;
  docType: 'user' | 'service' | 'install' | 'other';
  coveredModels: string[];
}) {
  const admin = createAdminClient();
  const { error: updateErr } = await admin
    .from('manuals')
    .update({
      status: 'ready',
      page_count: params.pageCount,
      chunk_count: params.chunkCount,
      ocr_page_count: params.ocrPageCount,
      doc_type: params.docType,
      covered_models: params.coveredModels,
      embedding_model: GEMINI_EMBEDDING_MODEL,
      embedding_dims: EMBEDDING_DIMS,
      error_message: null,
    })
    .eq('id', params.manualId);

  if (updateErr) {
    throw new Error(`Failed finalizing manual row: ${updateErr.message}`);
  }
}

export async function commitManualChunks(params: {
  manualId: string;
  deviceId: string;
  userId: string;
  brand?: string | null;
  model?: string | null;
  chunks: ManualChunkDraft[];
  vectors: number[][];
  pageCount: number;
  ocrPageCount: number;
  docType: 'user' | 'service' | 'install' | 'other';
  coveredModels: string[];
}) {
  // Remove prior chunks if re-indexing
  await prepareChunkCommit(params.manualId);

  const INSERT_BATCH = 50;
  for (let i = 0; i < params.chunks.length; i += INSERT_BATCH) {
    await insertChunkSlice({
      manualId: params.manualId,
      deviceId: params.deviceId,
      userId: params.userId,
      chunks: params.chunks.slice(i, i + INSERT_BATCH),
      vectors: params.vectors.slice(i, i + INSERT_BATCH),
    });
  }

  await finalizeManual({
    manualId: params.manualId,
    chunkCount: params.chunks.length,
    pageCount: params.pageCount,
    ocrPageCount: params.ocrPageCount,
    docType: params.docType,
    coveredModels: params.coveredModels,
  });
}

export async function markManualFailed(manualId: string, err: unknown) {
  const admin = createAdminClient();
  const msg = err instanceof Error ? err.message : String(err);
  await admin
    .from('manuals')
    .update({
      status: 'failed',
      error_message: msg.slice(0, 500),
    })
    .eq('id', manualId);
}

export async function ingestPdfManualDirect(manualId: string) {
  const admin = createAdminClient();
  const { data: manual, error } = await admin
    .from('manuals')
    .select('*')
    .eq('id', manualId)
    .single();

  if (error || !manual) {
    throw new Error('Manual record not found');
  }

  await admin
    .from('manuals')
    .update({ status: 'processing', error_message: null })
    .eq('id', manualId);

  try {
    if (!manual.storage_path) {
      throw new Error('Manual has no storage_path to process.');
    }

    const { data: fileBlob, error: downloadErr } = await admin.storage
      .from('manuals')
      .download(manual.storage_path);

    if (downloadErr || !fileBlob) {
      throw new Error(downloadErr?.message ?? 'Failed to download PDF from storage');
    }

    const { data: device } = await admin
      .from('devices')
      .select('brand, model_number')
      .eq('id', manual.device_id)
      .maybeSingle();

    const pdfBytes = new Uint8Array(await fileBlob.arrayBuffer());
    const extracted = await extractPdfPages(pdfBytes);
    const mergedPages = [...extracted.pages];

    let ocrPageCount = 0;
    if (extracted.scannedPageNumbers.length > 0) {
      const ocrResult = await ocrScannedPages(
        pdfBytes,
        extracted.scannedPageNumbers,
        manual.user_id
      );
      ocrPageCount = ocrResult.ocrPageCount;
      for (const [pageNum, markdown] of ocrResult.ocrTextByPage.entries()) {
        mergedPages[pageNum - 1] = markdown;
      }
    }

    const profile = await extractDocumentProfile(mergedPages, manual.user_id);
    const chunks = chunkManualPages(mergedPages);

    if (chunks.length === 0) {
      throw new Error('No readable text chunks could be extracted from this PDF.');
    }

    const brand = device?.brand ?? profile.brand ?? null;
    const model = device?.model_number ?? profile.covered_models[0] ?? null;
    const inputs = chunks.map((c) => buildEmbeddingInput(c, { brand, model }));
    const vectors = await embedDocuments(inputs, manual.user_id);

    await commitManualChunks({
      manualId: manual.id,
      deviceId: manual.device_id,
      userId: manual.user_id,
      brand,
      model,
      chunks,
      vectors,
      pageCount: extracted.totalPages,
      ocrPageCount,
      docType: profile.doc_type,
      coveredModels: profile.covered_models,
    });

    return { chunks: chunks.length, pageCount: extracted.totalPages, ocrPageCount };
  } catch (err) {
    await markManualFailed(manualId, err);
    throw err;
  }
}

export async function ingestTextGuideManual(params: {
  manualId: string;
  deviceId: string;
  userId: string;
  brand?: string | null;
  model?: string | null;
  markdownPages: string[];
}) {
  const admin = createAdminClient();
  await admin
    .from('manuals')
    .update({ status: 'processing', error_message: null })
    .eq('id', params.manualId);

  try {
    const chunks = chunkManualPages(params.markdownPages);
    if (chunks.length === 0) {
      throw new Error('Guide had insufficient readable text.');
    }

    const inputs = chunks.map((c) =>
      buildEmbeddingInput(c, { brand: params.brand, model: params.model })
    );
    const vectors = await embedDocuments(inputs, params.userId);

    await commitManualChunks({
      manualId: params.manualId,
      deviceId: params.deviceId,
      userId: params.userId,
      brand: params.brand,
      model: params.model,
      chunks,
      vectors,
      pageCount: params.markdownPages.length,
      ocrPageCount: 0,
      docType: 'other',
      coveredModels: params.model ? [params.model] : [],
    });
  } catch (err) {
    await markManualFailed(params.manualId, err);
    throw err;
  }
}
