import { extractText, getDocumentProxy } from 'unpdf';

export const MAX_PDF_PAGES = 400;
export const MAX_PDF_BYTES = 25 * 1024 * 1024; // 25 MB
export const SCANNED_PAGE_CHAR_THRESHOLD = 100;

export interface ExtractedPdfResult {
  totalPages: number;
  pages: string[];
  scannedPageNumbers: number[]; // 1-based page numbers
}

export function isPdfMagicBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 4) return false;
  return (
    bytes[0] === 0x25 && // %
    bytes[1] === 0x50 && // P
    bytes[2] === 0x44 && // D
    bytes[3] === 0x46 // F
  );
}

export async function extractPdfPages(
  pdfBytes: Uint8Array
): Promise<ExtractedPdfResult> {
  if (!isPdfMagicBytes(pdfBytes)) {
    throw new Error('File does not start with %PDF header.');
  }

  if (pdfBytes.byteLength > MAX_PDF_BYTES) {
    throw new Error('PDF exceeds the 25 MB free-tier upload limit.');
  }

  // Copy bytes so pdfjs does not detach a caller-owned buffer
  const proxy = await getDocumentProxy(new Uint8Array(pdfBytes));
  const { totalPages, text } = await extractText(proxy, { mergePages: false });

  if (totalPages > MAX_PDF_PAGES) {
    throw new Error(
      `PDF has ${totalPages} pages, exceeding the ${MAX_PDF_PAGES}-page limit.`
    );
  }

  const pages = Array.isArray(text) ? text : [String(text ?? '')];
  const scannedPageNumbers: number[] = [];

  for (let i = 0; i < pages.length; i++) {
    const compact = pages[i].replace(/\s+/g, '');
    if (compact.length < SCANNED_PAGE_CHAR_THRESHOLD) {
      scannedPageNumbers.push(i + 1);
    }
  }

  return {
    totalPages,
    pages,
    scannedPageNumbers,
  };
}
