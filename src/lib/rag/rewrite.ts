import { generateText, Output } from 'ai';
import { runWithModelFallback } from '@/lib/ai/modelRouter';
import { queryAnalysisSchema, type QueryAnalysis } from '@/lib/ai/schemas';

export async function analyzeAndRewriteQuery(params: {
  question: string;
  recentTurns: Array<{ role: 'user' | 'assistant'; content: string }>;
  brand?: string | null;
  model?: string | null;
  productType?: string | null;
}): Promise<QueryAnalysis> {
  const historyBlock = params.recentTurns
    .slice(-6)
    .map((t) => `${t.role.toUpperCase()}: ${t.content.slice(0, 400)}`)
    .join('\n');

  const fallbackCodes = params.question.match(/\b([A-Z]{1,3}\d{1,3}|OE|UE|LE|FE|CL|PF|dE|tE)\b/g) ?? [];
  const fallbackParts = params.question.match(/\b[A-Z0-9]{6,14}\b/g) ?? [];

  try {
    const { result } = await runWithModelFallback('utility', async ({ model }) => {
      const res = await generateText({
        model,
        output: Output.object({ schema: queryAnalysisSchema }),
        prompt: [
          'Rewrite and analyze this product support / repair question for retrieval from an owner or service manual.',
          `Device context: ${[params.brand, params.model, params.productType].filter(Boolean).join(' ') || 'Generic product'}`,
          historyBlock ? `Recent conversation:\n${historyBlock}` : '',
          `Latest user question: ${params.question}`,
          '',
          'Produce:',
          '- standalone_question: resolve pronouns like "it" or "that code" from history',
          '- error_codes: exact error/fault codes mentioned',
          '- part_numbers: exact OEM part numbers mentioned',
          '- symptoms: physical symptoms',
          '- is_how_to: true if asking steps/procedure/repair/reset',
          '- search_variants: 2 to 3 concise search strings mixing symptom wording, formal manual wording, and codes.',
        ]
          .filter(Boolean)
          .join('\n'),
      });
      return res.output;
    });

    if (result.search_variants.length === 0) {
      result.search_variants = [result.standalone_question || params.question];
    }
    return result;
  } catch (err) {
    console.warn('[rewrite] Query rewrite fallback:', err);
    return {
      standalone_question: params.question,
      error_codes: fallbackCodes,
      part_numbers: fallbackParts,
      symptoms: [params.question],
      is_how_to: /\b(how|fix|repair|reset|clean|start|replace|remove|test)\b/i.test(
        params.question
      ),
      search_variants: [params.question],
    };
  }
}
