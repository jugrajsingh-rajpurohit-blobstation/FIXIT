import { generateText, Output } from 'ai';
import { runWithModelFallback } from '@/lib/ai/modelRouter';
import { documentProfileSchema, type DocumentProfile } from '@/lib/ai/schemas';

export async function extractDocumentProfile(
  pages: string[],
  userId?: string
): Promise<DocumentProfile> {
  const openingText = pages
    .slice(0, 4)
    .map((text, idx) => `--- Page ${idx + 1} ---\n${text}`)
    .join('\n\n')
    .slice(0, 8000);

  if (!openingText.trim()) {
    return {
      doc_type: 'other',
      product_type: null,
      brand: null,
      covered_models: [],
    };
  }

  try {
    void userId;
    const { result } = await runWithModelFallback('utility', async ({ model }) => {
      const res = await generateText({
        model,
        output: Output.object({ schema: documentProfileSchema }),
        prompt: [
          'Inspect the opening pages of this product manual and identify:',
          '1. doc_type: user, service, install, or other',
          '2. product_type (e.g., Front-Load Washing Machine, Ceiling Fan)',
          '3. brand name',
          '4. covered_models: every model number or model series explicitly listed on the cover or first pages.',
          '',
          openingText,
        ].join('\n'),
      });
      return res.output;
    });

    return result;
  } catch (err) {
    console.warn('[profile] Failed to extract document profile:', err);
    return {
      doc_type: 'user',
      product_type: null,
      brand: null,
      covered_models: [],
    };
  }
}
