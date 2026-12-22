'use client';

import { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  Loader2,
  FileText,
  Maximize,
} from 'lucide-react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export function ManualPageViewer({
  manualId,
  initialPage = 1,
  className,
}: {
  manualId: string | null;
  initialPage?: number;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pdfDocCacheRef = useRef<{
    url: string;
    doc: PDFDocumentProxy;
    destroy: () => Promise<void>;
  } | null>(null);

  const [prevInitialPage, setPrevInitialPage] = useState(initialPage);
  const [pageNumber, setPageNumber] = useState<number>(initialPage);
  const [fitWidth, setFitWidth] = useState<boolean>(true);
  const [manualScale, setManualScale] = useState<number>(1.0);
  const [containerWidth, setContainerWidth] = useState<number>(0);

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
    effectiveScale: number;
    error: string | null;
  } | null>(null);

  if (initialPage !== prevInitialPage) {
    setPrevInitialPage(initialPage);
    setPageNumber(initialPage);
  }

  // Measure viewer container width with debounce to avoid scrollbar-induced loops
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    let initialized = false;

    const applyWidth = () => {
      // clientWidth excludes any vertical scrollbar; keep a small buffer
      const next = Math.round(el.clientWidth);
      if (next <= 0) return;
      setContainerWidth((prev) => (Math.abs(prev - next) >= 12 ? next : prev));
    };

    const observer = new ResizeObserver(() => {
      if (!initialized) {
        initialized = true;
        applyWidth();
        return;
      }
      if (timer) clearTimeout(timer);
      timer = setTimeout(applyWidth, 120);
    });

    observer.observe(el);
    const rafId = requestAnimationFrame(() => {
      initialized = true;
      applyWidth();
    });

    return () => {
      cancelAnimationFrame(rafId);
      if (timer) clearTimeout(timer);
      observer.disconnect();
    };
  }, [manualId]);

  // Fetch signed PDF URL or text content for selected manual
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

  // Cleanup cached PDF document on unmount
  useEffect(() => {
    return () => {
      pdfDocCacheRef.current?.destroy().catch(() => {});
      pdfDocCacheRef.current = null;
    };
  }, []);

  const pdfUrl =
    manualId && pdfState?.manualId === manualId ? pdfState.url : null;
  const textContent =
    manualId && pdfState?.manualId === manualId ? pdfState.text : null;
  const sourceUrl =
    manualId && pdfState?.manualId === manualId ? pdfState.sourceUrl : null;
  const fetchError =
    manualId && pdfState?.manualId === manualId ? pdfState.error : null;

  const readyForRender = Boolean(pdfUrl && (!fitWidth || containerWidth > 0));
  const scaleSignature = fitWidth
    ? `fit:${containerWidth}`
    : `manual:${manualScale}`;
  const renderKey = readyForRender
    ? `${pdfUrl}:${pageNumber}:${scaleSignature}`
    : null;

  useEffect(() => {
    if (!pdfUrl || !renderKey || !canvasRef.current) return;
    let active = true;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;

    (async () => {
      try {
        let pdfDoc: PDFDocumentProxy;
        if (pdfDocCacheRef.current?.url === pdfUrl) {
          pdfDoc = pdfDocCacheRef.current.doc;
        } else {
          pdfDocCacheRef.current?.destroy().catch(() => {});
          pdfDocCacheRef.current = null;

          const pdfjsLib = await import('pdfjs-dist');
          pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
            'pdfjs-dist/build/pdf.worker.min.mjs',
            import.meta.url
          ).toString();

          const loadingTask = pdfjsLib.getDocument({ url: pdfUrl });
          pdfDoc = await loadingTask.promise;
          if (!active) {
            loadingTask.destroy().catch(() => {});
            return;
          }
          pdfDocCacheRef.current = {
            url: pdfUrl,
            doc: pdfDoc,
            destroy: () => loadingTask.destroy(),
          };
        }

        const targetPage = Math.max(1, Math.min(pageNumber, pdfDoc.numPages));
        const page = await pdfDoc.getPage(targetPage);
        if (!active || !canvasRef.current) return;

        const baseViewport = page.getViewport({ scale: 1 });
        const availableWidth = Math.max(240, containerWidth - 36);
        const computedScale = fitWidth
          ? Math.max(0.4, Math.min(2.5, availableWidth / baseViewport.width))
          : manualScale;

        const dpr =
          typeof window !== 'undefined'
            ? Math.min(window.devicePixelRatio || 1, 2)
            : 1;
        const viewport = page.getViewport({ scale: computedScale * dpr });

        // Render to an offscreen canvas so concurrent renders never collide
        // and the visible canvas stays steady with zero flicker.
        const offscreen = document.createElement('canvas');
        offscreen.width = Math.floor(viewport.width);
        offscreen.height = Math.floor(viewport.height);
        const offCtx = offscreen.getContext('2d');
        if (!offCtx) return;

        const task = page.render({
          canvasContext: offCtx,
          viewport,
          canvas: offscreen,
        });
        renderTask = task;
        await task.promise;

        if (!active || !canvasRef.current) return;
        const targetCanvas = canvasRef.current;
        targetCanvas.width = offscreen.width;
        targetCanvas.height = offscreen.height;
        targetCanvas.style.width = `${Math.floor(viewport.width / dpr)}px`;
        targetCanvas.style.height = `${Math.floor(viewport.height / dpr)}px`;
        const targetCtx = targetCanvas.getContext('2d');
        if (targetCtx) {
          targetCtx.drawImage(offscreen, 0, 0);
        }

        setRenderState({
          key: renderKey,
          numPages: pdfDoc.numPages,
          effectiveScale: computedScale,
          error: null,
        });
      } catch (err) {
        if (
          err &&
          typeof err === 'object' &&
          'name' in err &&
          err.name === 'RenderingCancelledException'
        ) {
          return;
        }
        if (active) {
          setRenderState({
            key: renderKey,
            numPages: 0,
            effectiveScale: manualScale,
            error:
              err instanceof Error ? err.message : 'Unable to render PDF page.',
          });
        }
      }
    })();

    return () => {
      active = false;
      renderTask?.cancel();
    };
  }, [pdfUrl, renderKey, pageNumber, fitWidth, manualScale, containerWidth]);

  if (!manualId) {
    return (
      <div
        className={cn(
          'rounded-lg border border-dashed border-[var(--border)] p-8 text-center text-xs text-[var(--muted-foreground)] space-y-2 flex flex-col items-center justify-center',
          className
        )}
      >
        <FileText className="h-6 w-6 mx-auto opacity-50" />
        <p>
          Select a manual or click a page citation like &ldquo;View p.14&rdquo;
          to inspect the exact manual page.
        </p>
      </div>
    );
  }

  const fetchingUrl = pdfState?.manualId !== manualId;
  const rendering =
    fetchingUrl ||
    (Boolean(pdfUrl) && (!renderKey || renderState?.key !== renderKey));
  const hasRenderedPage = Boolean(
    pdfUrl &&
      renderState &&
      renderState.key.startsWith(`${pdfUrl}:`) &&
      renderState.numPages > 0 &&
      !renderState.error
  );
  const numPages =
    pdfUrl && renderState?.key.startsWith(`${pdfUrl}:`)
      ? renderState.numPages
      : 0;
  const activeScale =
    pdfUrl && renderState?.key.startsWith(`${pdfUrl}:`)
      ? renderState.effectiveScale
      : manualScale;
  const error =
    fetchError ?? (renderState?.key === renderKey ? renderState.error : null);

  function commitPageJump(raw: string) {
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed) || parsed < 1) return;
    const clamped = numPages > 0 ? Math.min(parsed, numPages) : parsed;
    setPageNumber(clamped);
  }

  return (
    <div
      className={cn(
        'rounded-lg border border-[var(--border)] bg-[var(--card)] flex flex-col overflow-hidden',
        className
      )}
    >
      {pdfUrl ? (
        <div className="shrink-0 px-3 py-2 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2 bg-[var(--muted)]/40">
          <div className="flex items-center gap-1.5">
            <Button
              size="icon"
              variant="outline"
              className="h-8 w-8"
              disabled={pageNumber <= 1}
              onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
              title="Previous page"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <div className="flex items-center gap-1 text-xs font-medium px-1">
              <span className="text-[var(--muted-foreground)]">Page</span>
              <input
                key={pageNumber}
                type="text"
                inputMode="numeric"
                defaultValue={String(pageNumber)}
                aria-label="Page number"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    commitPageJump(e.currentTarget.value);
                    e.currentTarget.blur();
                  }
                }}
                onBlur={(e) => commitPageJump(e.currentTarget.value)}
                className="w-10 h-7 rounded border border-[var(--border)] bg-[var(--card)] text-center text-xs focus:outline-none focus:ring-1 focus:ring-[var(--ring)]"
              />
              {numPages > 0 && (
                <span className="text-[var(--muted-foreground)]">
                  / {numPages}
                </span>
              )}
            </div>
            <Button
              size="icon"
              variant="outline"
              className="h-8 w-8"
              disabled={numPages > 0 && pageNumber >= numPages}
              onClick={() => setPageNumber((p) => p + 1)}
              title="Next page"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>

          <div className="flex items-center gap-1">
            <Button
              size="icon"
              variant="outline"
              className="h-8 w-8"
              title="Zoom out"
              onClick={() => {
                setFitWidth(false);
                setManualScale(Math.max(0.5, +(activeScale - 0.15).toFixed(2)));
              }}
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </Button>
            <span className="text-xs text-[var(--muted-foreground)] w-11 text-center tabular-nums">
              {Math.round(activeScale * 100)}%
            </span>
            <Button
              size="icon"
              variant="outline"
              className="h-8 w-8"
              title="Zoom in"
              onClick={() => {
                setFitWidth(false);
                setManualScale(Math.min(2.5, +(activeScale + 0.15).toFixed(2)));
              }}
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </Button>
            <Button
              size="sm"
              variant={fitWidth ? 'accent' : 'outline'}
              className="h-8 px-2 text-xs ml-0.5"
              title="Fit page to panel width"
              onClick={() => setFitWidth(true)}
            >
              <Maximize className="h-3 w-3" />
              Fit
            </Button>
          </div>
        </div>
      ) : textContent ? (
        <div className="shrink-0 px-3 py-2 border-b border-[var(--border)] flex items-center justify-between gap-2 bg-[var(--muted)]/40">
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

      <div className="relative flex-1 min-h-0 flex flex-col">
        {!textContent && rendering && hasRenderedPage && !error && (
          <div className="pointer-events-none absolute top-3 right-5 z-10 inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--card)]/90 backdrop-blur px-2.5 py-1 text-[11px] text-[var(--muted-foreground)] shadow-sm">
            <Loader2 className="h-3 w-3 animate-spin text-[var(--accent)]" />
            Page {pageNumber}
          </div>
        )}

        <div
          ref={containerRef}
          style={{ scrollbarGutter: 'stable' }}
          className="flex-1 min-h-0 p-3 overflow-auto bg-[var(--muted)]/30"
        >
          {textContent ? (
            <div className="w-full rounded border border-[var(--border)] bg-[var(--card)] text-[var(--foreground)] p-4 text-xs leading-relaxed whitespace-pre-wrap shadow-sm">
              {textContent}
            </div>
          ) : (
            <>
              {rendering && !hasRenderedPage && !error && (
                <div className="flex items-center justify-center gap-2 py-12 text-xs text-[var(--muted-foreground)]">
                  <Loader2 className="h-4 w-4 animate-spin" /> Loading manual...
                </div>
              )}
              {error && (
                <div className="py-8 text-xs text-red-500 text-center">
                  {error}
                </div>
              )}
              <canvas
                ref={canvasRef}
                className={
                  error || !hasRenderedPage
                    ? 'hidden'
                    : 'mx-auto block shadow-md rounded border border-[var(--border)] bg-white'
                }
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
