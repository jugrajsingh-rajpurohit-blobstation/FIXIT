'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut, Loader2, FileText } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function ManualPageViewer({
  manualId,
  initialPage = 1,
}: {
  manualId: string | null;
  initialPage?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [prevInitialPage, setPrevInitialPage] = useState(initialPage);
  const [pageNumber, setPageNumber] = useState<number>(initialPage);
  const [scale, setScale] = useState<number>(1.15);

  const [pdfState, setPdfState] = useState<{
    manualId: string;
    url: string | null;
    text: string | null;
    sourceUrl: string | null;
    error: string | null;
  } | null>(null);

  const [renderState, setRenderState] = useState<{
    key: string;
    numPages: number;
    error: string | null;
  } | null>(null);

  if (initialPage !== prevInitialPage) {
    setPrevInitialPage(initialPage);
    setPageNumber(initialPage);
  }

  useEffect(() => {
    if (!manualId) return;
    let cancelled = false;

    fetch(`/api/manuals/${manualId}?withText=1`)
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        if (data.signedUrl) {
          setPdfState({
            manualId,
            url: data.signedUrl,
            text: null,
            sourceUrl: null,
            error: null,
          });
        } else if (data.textContent) {
          setPdfState({
            manualId,
            url: null,
            text: data.textContent,
            sourceUrl: data.manual?.source_url ?? null,
            error: null,
          });
        } else {
          setPdfState({
            manualId,
            url: null,
            text: null,
            sourceUrl: null,
            error: 'No PDF or extracted text attached to this manual entry.',
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPdfState({
            manualId,
            url: null,
            text: null,
            sourceUrl: null,
            error: 'Failed to fetch signed manual URL.',
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [manualId]);

  const pdfUrl =
    manualId && pdfState?.manualId === manualId ? pdfState.url : null;
  const textContent =
    manualId && pdfState?.manualId === manualId ? pdfState.text : null;
  const sourceUrl =
    manualId && pdfState?.manualId === manualId ? pdfState.sourceUrl : null;
  const fetchError =
    manualId && pdfState?.manualId === manualId ? pdfState.error : null;
  const renderKey = pdfUrl ? `${pdfUrl}:${pageNumber}:${scale}` : null;

  useEffect(() => {
    if (!pdfUrl || !renderKey || !canvasRef.current) return;
    let active = true;
    let loadingTask: { destroy: () => Promise<void> } | null = null;

    (async () => {
      try {
        const pdfjsLib = await import('pdfjs-dist');
        pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
          'pdfjs-dist/build/pdf.worker.min.mjs',
          import.meta.url
        ).toString();

        const task = pdfjsLib.getDocument({ url: pdfUrl });
        loadingTask = task;
        const pdfDoc = await task.promise;
        if (!active) return;

        const targetPage = Math.max(1, Math.min(pageNumber, pdfDoc.numPages));
        const page = await pdfDoc.getPage(targetPage);
        if (!active || !canvasRef.current) return;

        const viewport = page.getViewport({ scale });
        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        canvas.height = viewport.height;
        canvas.width = viewport.width;

        await page.render({ canvasContext: ctx, viewport, canvas }).promise;
        if (active) {
          setRenderState({
            key: renderKey,
            numPages: pdfDoc.numPages,
            error: null,
          });
        }
      } catch (err) {
        if (active) {
          setRenderState({
            key: renderKey,
            numPages: 0,
            error: err instanceof Error ? err.message : 'Unable to render PDF page.',
          });
        }
      }
    })();

    return () => {
      active = false;
      loadingTask?.destroy().catch(() => {});
    };
  }, [pdfUrl, renderKey, pageNumber, scale]);

  if (!manualId) {
    return (
      <div className="rounded-lg border border-dashed border-[var(--border)] p-8 text-center text-xs text-[var(--muted-foreground)] space-y-2">
        <FileText className="h-6 w-6 mx-auto opacity-50" />
        <p>Select a manual or click a page citation like &ldquo;View p.14&rdquo; to inspect the exact manual page.</p>
      </div>
    );
  }

  const loading =
    pdfState?.manualId !== manualId ||
    Boolean(renderKey && renderState?.key !== renderKey);
  const numPages =
    renderState?.key === renderKey ? renderState.numPages : 0;
  const error =
    fetchError ?? (renderState?.key === renderKey ? renderState.error : null);

  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] flex flex-col overflow-hidden">
      {pdfUrl ? (
      <div className="px-3 py-2 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2 bg-[var(--muted)]/40">
        <div className="flex items-center gap-1.5">
          <Button
            size="icon"
            variant="outline"
            disabled={pageNumber <= 1 || loading}
            onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="text-xs font-medium px-2">
            Page {pageNumber} {numPages ? `/ ${numPages}` : ''}
          </span>
          <Button
            size="icon"
            variant="outline"
            disabled={(numPages > 0 && pageNumber >= numPages) || loading}
            onClick={() => setPageNumber((p) => p + 1)}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            size="icon"
            variant="outline"
            onClick={() => setScale((s) => Math.max(0.6, +(s - 0.2).toFixed(1)))}
          >
            <ZoomOut className="h-4 w-4" />
          </Button>
          <span className="text-xs text-[var(--muted-foreground)] w-10 text-center">
            {Math.round(scale * 100)}%
          </span>
          <Button
            size="icon"
            variant="outline"
            onClick={() => setScale((s) => Math.min(2.4, +(s + 0.2).toFixed(1)))}
          >
            <ZoomIn className="h-4 w-4" />
          </Button>
        </div>
      </div>
      ) : textContent ? (
      <div className="px-3 py-2 border-b border-[var(--border)] flex items-center justify-between gap-2 bg-[var(--muted)]/40">
        <span className="text-xs font-medium">
          Text guide — no PDF attached
        </span>
        {sourceUrl && (
          <a
            href={sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs text-[var(--accent)] hover:underline"
          >
            Open source
          </a>
        )}
      </div>
      ) : null}

      <div className="p-3 overflow-auto max-h-[560px] flex justify-center bg-slate-900/5">
        {textContent ? (
          <div className="w-full rounded border border-[var(--border)] bg-white p-3 text-xs leading-relaxed whitespace-pre-wrap shadow-md">
            {textContent}
          </div>
        ) : (
          <>
            {loading && (
              <div className="flex items-center gap-2 py-8 text-xs text-[var(--muted-foreground)]">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading manual...
              </div>
            )}
            {error && !loading && (
              <div className="py-8 text-xs text-red-500 text-center">
                {error}
              </div>
            )}
            <canvas
              ref={canvasRef}
              className={
                loading || error
                  ? 'hidden'
                  : 'shadow-md rounded border border-[var(--border)] bg-white'
              }
            />
          </>
        )}
      </div>
    </div>
  );
}
