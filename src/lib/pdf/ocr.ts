import { PDFDocument } from 'pdf-lib';
import { generateText } from 'ai';
import { runWithModelFallback } from '@/lib/ai/modelRouter';
import { consumeQuota } from '@/lib/search/quotaGuard';

export const MAX_OCR_PAGES_PER_MANUAL = 60;
const OCR_BATCH_SIZE = 4;

export interface OcrPagesResult {
  ocrTextByPage: Map<number, string>;
  ocrPageCount: number;
}

export async function ocrScannedPages(
  pdfBytes: Uint8Array,
  scannedPageNumbers: number[],
  userId?: string
): Promise<OcrPagesResult> {
  const ocrTextByPage = new Map<number, string>();
  const targetPages = scannedPageNumbers.slice(0, MAX_OCR_PAGES_PER_MANUAL);
  if (targetPages.length === 0) {
    return { ocrTextByPage, ocrPageCount: 0 };
  }

  const srcDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
  let processed = 0;

  for (let i = 0; i < targetPages.length; i += OCR_BATCH_SIZE) {
    const batchPageNums = targetPages.slice(i, i + OCR_BATCH_SIZE);
    const quota = await consumeQuota('gemini_ocr', 1, userId);
    if (!quota.allowed) {
      console.warn('[ocr] Daily Gemini OCR quota reached; stopping early.');
      break;
    }

    const sliceDoc = await PDFDocument.create();
    const zeroBasedIndices = batchPageNums
      .map((p) => p - 1)
      .filter((idx) => idx >= 0 && idx < srcDoc.getPageCount());

    if (zeroBasedIndices.length === 0) continue;

    const copied = await sliceDoc.copyPages(srcDoc, zeroBasedIndices);
    for (const page of copied) {
      sliceDoc.addPage(page);
    }
    const sliceBytes = await sliceDoc.save();

    const pageListStr = batchPageNums.join(', ');
    const { result } = await runWithModelFallback(
      'utility',
      async ({ model }) => {
        const res = await generateText({
          model,
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'text',
                  text: [
                    `Extract all readable text from these ${batchPageNums.length} PDF pages (original page numbers: ${pageListStr}).`,
                    'Return clean Markdown for each page preceded by an exact marker line: ===PAGE <original_page_number>===',
                    'Preserve tables in Markdown pipe format, keep error codes and specs exact, and add a concise one-line description for every diagram or figure like: Figure: <description>.',
                  ].join('\n'),
                },
                {
                  type: 'file',
                  data: sliceBytes,
                  mediaType: 'application/pdf',
                  filename: `ocr-pages-${batchPageNums[0]}.pdf`,
                },
              ],
            },
          ],
        });
        return res.text;
      },
      { requireVision: true }
    );

    const parsed = parsePageMarkers(result, batchPageNums);
    for (const [pageNum, markdown] of parsed.entries()) {
      ocrTextByPage.set(pageNum, markdown);
      processed++;
    }
  }

  return {
    ocrTextByPage,
    ocrPageCount: processed,
  };
}

function parsePageMarkers(
  rawText: string,
  fallbackPages: number[]
): Map<number, string> {
  const result = new Map<number, string>();
  const markerRegex = /===PAGE\s+(\d+)===/g;
  const matches: Array<{ pageNum: number; start: number; end: number }> = [];

  let match: RegExpExecArray | null;
  while ((match = markerRegex.exec(rawText)) !== null) {
    matches.push({
      pageNum: Number.parseInt(match[1], 10),
      start: match.index,
      end: match.index + match[0].length,
    });
  }

  if (matches.length === 0) {
    if (fallbackPages.length === 1) {
      result.set(fallbackPages[0], rawText.trim());
    } else if (fallbackPages.length > 0) {
      result.set(fallbackPages[0], rawText.trim());
    }
    return result;
  }

  for (let i = 0; i < matches.length; i++) {
    const current = matches[i];
    const nextStart = i + 1 < matches.length ? matches[i + 1].start : rawText.length;
    const body = rawText.slice(current.end, nextStart).trim();
    if (body) {
      result.set(current.pageNum, body);
    }
  }

  return result;
}
