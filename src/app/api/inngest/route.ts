import { serve } from 'inngest/next';
import { inngest } from '@/inngest/client';
import { ingestManualFunction } from '@/inngest/functions/ingest-manual';
import { findManualFunction } from '@/inngest/functions/find-manual';

export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: [ingestManualFunction, findManualFunction],
});
