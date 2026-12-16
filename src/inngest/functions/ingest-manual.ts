import { inngest } from '@/inngest/client';
import { createAdminClient } from '@/lib/supabase/admin';
import { extractPdfPages } from '@/lib/pdf/extract';
import { ocrScannedPages } from '@/lib/pdf/ocr';
import { extractDocumentProfile } from '@/lib/pdf/profile';
import { buildEmbeddingInput, chunkManualPages } from '@/lib/rag/chunker';
import { buildEmbeddingBatches, embedDocuments } from '@/lib/rag/embed';
import {
  finalizeManual,
  insertChunkSlice,
  markManualFailed,
} from '@/lib/rag/ingest';

export const ingestManualFunction = inngest.createFunction(
  {
    id: 'ingest-manual-rag',
    triggers: [{ event: 'manual/ingest.requested' }],
    retries: 2,
    throttle: {
      limit: 3,
      period: '1m',
      burst: 2,
      key: 'event.data.userId',
    },
    concurrency: {
      limit: 2,
    },
  },
  async ({ event, step }) => {
    const { manualId } = event.data as { manualId: string; userId: string };

    const context = await step.run('load-and-extract-pdf', async () => {
      const admin = createAdminClient();
      const { data: manual, error } = await admin
        .from('manuals')
        .select('*')
        .eq('id', manualId)
        .single();

      if (error || !manual) throw new Error('Manual not found');
      if (!manual.storage_path) throw new Error('Missing storage_path');

      await admin
        .from('manuals')
        .update({ status: 'processing', error_message: null })
        .eq('id', manualId);

      const { data: blob, error: dlError } = await admin.storage
        .from('manuals')
        .download(manual.storage_path);
      if (dlError || !blob) {
        throw new Error(dlError?.message ?? 'Failed to download manual');
      }

      const { data: device } = await admin
        .from('devices')
        .select('brand, model_number')
        .eq('id', manual.device_id)
        .maybeSingle();

      const bytes = new Uint8Array(await blob.arrayBuffer());
      const extracted = await extractPdfPages(bytes);

      return {
        manual,
        brand: device?.brand ?? null,
        model: device?.model_number ?? null,
        totalPages: extracted.totalPages,
        pages: extracted.pages,
        scannedPageNumbers: extracted.scannedPageNumbers,
      };
    });

    const pagesWithOcr = await step.run('ocr-scanned-pages', async () => {
      const merged = [...context.pages];
      if (context.scannedPageNumbers.length === 0) {
        return { pages: merged, ocrPageCount: 0 };
      }

      const admin = createAdminClient();
      const { data: blob } = await admin.storage
        .from('manuals')
        .download(context.manual.storage_path);
      if (!blob) return { pages: merged, ocrPageCount: 0 };

      const bytes = new Uint8Array(await blob.arrayBuffer());
      const ocr = await ocrScannedPages(
        bytes,
        context.scannedPageNumbers,
        context.manual.user_id
      );

      for (const [pageNum, md] of ocr.ocrTextByPage.entries()) {
        merged[pageNum - 1] = md;
      }

      return { pages: merged, ocrPageCount: ocr.ocrPageCount };
    });

    try {
      // Embedding is split across steps: each batch stays under the Gemini
      // free-tier tokens-per-minute cap and every step fits the 60s function
      // limit. step.sleep paces batches ~30s apart => max ~24k tokens per 60s.
      const chunked = await step.run('chunk-and-profile', async () => {
        const profile = await extractDocumentProfile(
          pagesWithOcr.pages,
          context.manual.user_id
        );
        const chunks = chunkManualPages(pagesWithOcr.pages);
        if (chunks.length === 0) {
          throw new Error('No readable text chunks extracted.');
        }

        const admin = createAdminClient();
        await admin.from('manual_chunks').delete().eq('manual_id', manualId);

        const brand = context.brand ?? profile.brand ?? null;
        const model = context.model ?? profile.covered_models[0] ?? null;
        const batchRanges = buildEmbeddingBatches(
          chunks.map((c) => buildEmbeddingInput(c, { brand, model }))
        ).map((b) => ({ startIndex: b.startIndex, count: b.texts.length }));

        return { chunks, brand, model, batchRanges, profile };
      });
      for (let i = 0; i < chunked.batchRanges.length; i++) {
        await step.run(`embed-batch-${i}`, async () => {
          const range = chunked.batchRanges[i];
          const slice = chunked.chunks.slice(
            range.startIndex,
            range.startIndex + range.count
          );
          const inputs = slice.map((c) =>
            buildEmbeddingInput(c, {
              brand: chunked.brand,
              model: chunked.model,
            })
          );
          const vectors = await embedDocuments(
            inputs,
            context.manual.user_id
          );
          await insertChunkSlice({
            manualId,
            deviceId: context.manual.device_id,
            userId: context.manual.user_id,
            chunks: slice,
            vectors,
          });
          return slice.length;
        });

        if (i < chunked.batchRanges.length - 1) {
          await step.sleep(`embed-pace-${i}`, '30s');
        }
      }

      const summary = await step.run('finalize', async () => {
        await finalizeManual({
          manualId,
          chunkCount: chunked.chunks.length,
          pageCount: context.totalPages,
          ocrPageCount: pagesWithOcr.ocrPageCount,
          docType: chunked.profile.doc_type,
          coveredModels: chunked.profile.covered_models,
        });
        return {
          status: 'ready',
          chunkCount: chunked.chunks.length,
          pageCount: context.totalPages,
          ocrPageCount: pagesWithOcr.ocrPageCount,
        };
      });

      return summary;
    } catch (err) {
      await markManualFailed(manualId, err);
      throw err;
    }
  }
);
