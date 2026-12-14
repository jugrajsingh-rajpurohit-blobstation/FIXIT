import { generateText, Output } from 'ai';
import { runWithModelFallback } from '@/lib/ai/modelRouter';
import {
  nameplateExtractionSchema,
  type NameplateExtraction,
} from '@/lib/ai/schemas';
import { consumeQuota } from '@/lib/search/quotaGuard';

export async function extractNameplateFromImage(
  imageBytes: Uint8Array,
  mediaType: string,
  userId?: string
): Promise<NameplateExtraction> {
  const quota = await consumeQuota('gemini_chat', 1, userId);
  if (!quota.allowed) {
    throw new Error('Daily AI quota reached for nameplate inspection.');
  }

  const { result } = await runWithModelFallback(
    'vision',
    async ({ model }) => {
      const res = await generateText({
        model,
        output: Output.object({ schema: nameplateExtractionSchema }),
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: 'Read this appliance or tool nameplate/rating sticker carefully. Extract the exact brand, model number, serial number, product type, and a concise device name. Do not guess digits that are unreadable; return null if unsure.',
              },
              {
                type: 'image',
                image: imageBytes,
                mediaType,
              },
            ],
          },
        ],
      });
      return res.output;
    },
    { requireVision: true }
  );

  return result;
}
