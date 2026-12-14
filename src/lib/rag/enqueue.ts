import { after } from 'next/server';
import { inngest } from '@/inngest/client';
import { env } from '@/lib/env';
import { ingestPdfManualDirect } from '@/lib/rag/ingest';

export async function enqueueManualIngestion(
  manualId: string,
  userId: string
): Promise<'inngest' | 'after'> {
  // Use Inngest whenever event key or dev server is configured
  if (env.inngestEventKey || process.env.INNGEST_DEV) {
    try {
      await inngest.send({
        name: 'manual/ingest.requested',
        data: { manualId, userId },
      });
      return 'inngest';
    } catch (err) {
      console.warn('[enqueue] Inngest dispatch failed, falling back to after():', err);
    }
  }

  after(async () => {
    try {
      await ingestPdfManualDirect(manualId);
    } catch (err) {
      console.error('[enqueue] Direct background ingestion failed:', err);
    }
  });

  return 'after';
}
