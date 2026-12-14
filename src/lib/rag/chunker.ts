import type { ChunkType } from '@/types/database';

export interface ManualChunkDraft {
  chunk_index: number;
  page_start: number;
  page_end: number;
  section_path: string;
  chunk_type: ChunkType;
  content: string;
  token_count: number;
  image_refs: string[];
}

export interface ChunkContext {
  brand?: string | null;
  model?: string | null;
}

const TARGET_TOKENS = 800;
const OVERLAP_TOKENS = 120;
const CHARS_PER_TOKEN = 4;
const TARGET_CHARS = TARGET_TOKENS * CHARS_PER_TOKEN; // ~3200 chars
const OVERLAP_CHARS = OVERLAP_TOKENS * CHARS_PER_TOKEN; // ~480 chars
const MIN_CHUNK_CHARS = 40;

export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / CHARS_PER_TOKEN));
}

export function buildEmbeddingInput(
  chunk: ManualChunkDraft,
  ctx: ChunkContext
): string {
  const prefix = [
    ctx.brand || 'Generic Brand',
    ctx.model || 'Unknown Model',
    chunk.section_path || 'General',
    `Page ${chunk.page_start}${chunk.page_end > chunk.page_start ? `-${chunk.page_end}` : ''}`,
  ].join(' | ');
  return `${prefix}\n\n${chunk.content}`;
}

interface TaggedBlock {
  pageNumber: number;
  sectionPath: string;
  chunkType: ChunkType;
  text: string;
  imageRefs: string[];
}

function detectHeading(line: string): string | null {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 90) return null;

  // Markdown heading from OCR
  const mdMatch = /^#{1,4}\s+(.+)$/.exec(trimmed);
  if (mdMatch) return mdMatch[1].trim();

  // Numbered heading e.g. "4.2 Troubleshooting" or "SECTION 5: MAINTENANCE"
  if (/^(?:section\s+)?\d+(?:\.\d+)*[:.\s-]+[A-Z][A-Za-z0-9\s,&/-]{2,70}$/i.test(trimmed)) {
    return trimmed.replace(/\s+/g, ' ');
  }

  // Known manual section keywords
  if (
    /^(troubleshooting|error\s+codes?|fault\s+codes?|maintenance|cleaning|installation|safety\s+instructions?|important\s+safety|specifications?|operating\s+instructions?|control\s+panel|parts\s+list|warranty)$/i.test(
      trimmed
    )
  ) {
    return trimmed;
  }

  // Short ALL CAPS heading line (without ending punctuation)
  if (
    trimmed.length >= 5 &&
    trimmed.length <= 60 &&
    /^[A-Z0-9\s/&:-]+$/.test(trimmed) &&
    /[A-Z]{3,}/.test(trimmed) &&
    !/^\d+$/.test(trimmed)
  ) {
    return trimmed;
  }

  return null;
}

function classifyBlock(text: string, sectionPath: string): ChunkType {
  const lower = text.toLowerCase();
  const secLower = sectionPath.toLowerCase();

  if (/\b(warning|caution|danger|shock hazard|fire hazard|do not)\b/i.test(text) &&
      (secLower.includes('safety') || /\b(warning|caution|danger)\b/i.test(text.slice(0, 120)))) {
    return 'safety';
  }

  if (
    secLower.includes('error') ||
    secLower.includes('fault') ||
    /(?:^|\n)\s*(?:error|code|fault)?\s*([A-Z]{1,3}\d{1,3}|[0-9]{2,3}|OE|UE|LE|dE|FE|PE|tE|CL|PF)\s*[-:|]/m.test(
      text
    )
  ) {
    return 'error_code';
  }

  if (
    secLower.includes('spec') ||
    (text.includes('|') && (text.match(/\|/g)?.length ?? 0) >= 4) ||
    /\b(voltage|wattage|dimensions|weight|rpm|hz|ampere|capacity)\b/i.test(lower)
  ) {
    return 'spec_table';
  }

  if (
    /(?:^|\n)\s*(?:\d+[.)]|step\s+\d+)\s+/im.test(text) ||
    secLower.includes('troubleshoot') ||
    secLower.includes('install') ||
    secLower.includes('clean') ||
    secLower.includes('maint')
  ) {
    return 'procedure';
  }

  return 'body';
}

function extractFigureRefs(text: string): string[] {
  const refs: string[] = [];
  const regex = /(?:Figure|Fig\.?)\s*[:#]?\s*([^\n.]{3,100})/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    refs.push(match[0].trim());
  }
  return refs.slice(0, 5);
}

function isRunningArtifact(paragraph: string): boolean {
  const trimmed = paragraph.trim();
  if (trimmed.length < MIN_CHUNK_CHARS) return true;
  if (/^(page\s*)?\d+(\s+of\s+\d+)?$/i.test(trimmed)) return true;
  return false;
}

export function chunkManualPages(pages: string[]): ManualChunkDraft[] {
  const blocks: TaggedBlock[] = [];
  let currentSection = 'General';

  for (let p = 0; p < pages.length; p++) {
    const pageNumber = p + 1;
    const rawPage = (pages[p] ?? '').replace(/\r\n/g, '\n').trim();
    if (!rawPage) continue;

    // Split page into logical paragraphs by blank lines
    const rawParagraphs = rawPage.split(/\n{2,}/);
    for (const para of rawParagraphs) {
      const lines = para.split('\n').map((l) => l.trimEnd());
      const firstLineHeading = lines[0] ? detectHeading(lines[0]) : null;
      let bodyText = para.trim();

      if (firstLineHeading) {
        currentSection = firstLineHeading;
        bodyText = lines.slice(1).join('\n').trim();
      }

      if (!bodyText || isRunningArtifact(bodyText)) continue;

      blocks.push({
        pageNumber,
        sectionPath: currentSection,
        chunkType: classifyBlock(bodyText, currentSection),
        text: bodyText,
        imageRefs: extractFigureRefs(bodyText),
      });
    }
  }

  const chunks: ManualChunkDraft[] = [];
  let bufferText = '';
  let bufferPageStart = 1;
  let bufferPageEnd = 1;
  let bufferSection = 'General';
  let bufferType: ChunkType = 'body';
  let bufferImages: string[] = [];

  const flush = () => {
    const clean = bufferText.trim();
    if (clean.length >= MIN_CHUNK_CHARS) {
      chunks.push({
        chunk_index: chunks.length,
        page_start: bufferPageStart,
        page_end: bufferPageEnd,
        section_path: bufferSection,
        chunk_type: bufferType,
        content: clean,
        token_count: estimateTokens(clean),
        image_refs: Array.from(new Set(bufferImages)),
      });
    }
  };

  for (const block of blocks) {
    if (!bufferText) {
      bufferText = block.text;
      bufferPageStart = block.pageNumber;
      bufferPageEnd = block.pageNumber;
      bufferSection = block.sectionPath;
      bufferType = block.chunkType;
      bufferImages = [...block.imageRefs];
      continue;
    }

    const sectionChanged = block.sectionPath !== bufferSection;
    const typeBoundary =
      (block.chunkType === 'error_code' ||
        bufferType === 'error_code' ||
        block.chunkType === 'safety' ||
        bufferType === 'safety') &&
      block.chunkType !== bufferType;
    const wouldExceed = bufferText.length + block.text.length + 2 > TARGET_CHARS;

    if (wouldExceed || (sectionChanged && bufferText.length > 220) || typeBoundary) {
      flush();

      // Overlap tail only within the same section to preserve procedure continuity
      const overlap =
        !sectionChanged && bufferText.length > OVERLAP_CHARS
          ? bufferText.slice(-OVERLAP_CHARS).replace(/^\S*\s+/, '')
          : '';

      bufferText = overlap ? `${overlap}\n\n${block.text}` : block.text;
      bufferPageStart = overlap ? bufferPageEnd : block.pageNumber;
      bufferPageEnd = block.pageNumber;
      bufferSection = block.sectionPath;
      bufferType = block.chunkType;
      bufferImages = [...block.imageRefs];
    } else {
      bufferText = `${bufferText}\n\n${block.text}`;
      bufferPageEnd = block.pageNumber;
      if (bufferType === 'body' && block.chunkType !== 'body') {
        bufferType = block.chunkType;
      }
      bufferImages.push(...block.imageRefs);
    }

    // If a single block is oversized (> 1.5x target), hard-split by lines
    while (bufferText.length > TARGET_CHARS * 1.5) {
      const slicePoint = bufferText.lastIndexOf('\n', TARGET_CHARS);
      const cutAt = slicePoint > 500 ? slicePoint : TARGET_CHARS;
      const head = bufferText.slice(0, cutAt).trim();
      const tail = bufferText.slice(cutAt).trim();

      if (head.length >= MIN_CHUNK_CHARS) {
        chunks.push({
          chunk_index: chunks.length,
          page_start: bufferPageStart,
          page_end: bufferPageEnd,
          section_path: bufferSection,
          chunk_type: bufferType,
          content: head,
          token_count: estimateTokens(head),
          image_refs: Array.from(new Set(bufferImages)),
        });
      }
      bufferText = tail;
      bufferPageStart = bufferPageEnd;
      bufferImages = [];
    }
  }

  flush();
  return chunks;
}
