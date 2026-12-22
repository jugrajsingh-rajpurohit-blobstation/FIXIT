'use client';

import 'driver.js/dist/driver.css';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import { driver, type DriveStep, type Driver } from 'driver.js';
import { Compass, Sparkles, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  buildTourSteps,
  type TourDeviceTab,
  type TourStep,
} from '@/components/tour/tourSteps';

const TOUR_SEEN_KEY = 'fixit_tour_seen_v1';

interface DeviceControls {
  setTab: (tab: TourDeviceTab) => void;
  setActiveConversationId: (id: string | null) => void;
  firstPopulatedConversationId: string | null;
  openPdfDrawer: () => void;
}

interface SectionControls {
  setShowAdd: (show: boolean) => void;
}

interface ProductTourContextValue {
  startTour: (startStepId?: string) => void;
  closeTour: () => void;
  registerDeviceControls: (controls: DeviceControls | null) => void;
  registerSectionControls: (controls: SectionControls | null) => void;
}

const ProductTourContext = createContext<ProductTourContextValue | null>(null);

export function useProductTour() {
  return useContext(ProductTourContext);
}

function isElementVisible(el: HTMLElement | null): el is HTMLElement {
  if (!el) return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function findVisibleElement(step: TourStep): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  if (step.targetSelector) {
    const primary = document.querySelector<HTMLElement>(step.targetSelector);
    if (isElementVisible(primary)) return primary;
  }
  if (step.fallbackSelector) {
    const fallback = document.querySelector<HTMLElement>(step.fallbackSelector);
    if (isElementVisible(fallback)) return fallback;
  }
  return null;
}

export function ProductTourProvider({
  featuredSectionId,
  featuredDeviceId,
  children,
}: {
  featuredSectionId: string | null;
  featuredDeviceId: string | null;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);

  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  const [seededTarget, setSeededTarget] = useState<{
    sectionId: string | null;
    deviceId: string | null;
  } | null>(null);

  const effectiveSectionId = seededTarget?.sectionId ?? featuredSectionId;
  const effectiveDeviceId = seededTarget?.deviceId ?? featuredDeviceId;

  const steps = useMemo(
    () =>
      buildTourSteps({
        featuredSectionId: effectiveSectionId,
        featuredDeviceId: effectiveDeviceId,
      }),
    [effectiveSectionId, effectiveDeviceId]
  );

  const [showWelcomePrompt, setShowWelcomePrompt] = useState(false);

  const driverRef = useRef<Driver | null>(null);
  const transitionAbortRef = useRef<{ aborted: boolean }>({ aborted: false });
  const isTransitioningRef = useRef(false);
  const deviceControlsRef = useRef<DeviceControls | null>(null);
  const sectionControlsRef = useRef<SectionControls | null>(null);
  const launchTourStepsRef = useRef<
    ((tourSteps: TourStep[], startIndex: number) => void) | null
  >(null);

  const registerDeviceControls = useCallback(
    (controls: DeviceControls | null) => {
      deviceControlsRef.current = controls;
    },
    []
  );

  const registerSectionControls = useCallback(
    (controls: SectionControls | null) => {
      sectionControlsRef.current = controls;
    },
    []
  );

  const markSeen = useCallback(() => {
    setShowWelcomePrompt(false);
    try {
      localStorage.setItem(TOUR_SEEN_KEY, '1');
    } catch {
      // Ignore storage errors
    }
  }, []);

  // Show non-blocking welcome prompt on first visit
  useEffect(() => {
    const rafId = requestAnimationFrame(() => {
      try {
        if (!localStorage.getItem(TOUR_SEEN_KEY)) {
          setShowWelcomePrompt(true);
        }
      } catch {
        // Ignore storage errors
      }
    });
    return () => cancelAnimationFrame(rafId);
  }, []);

  const applyStepUIState = useCallback((step: TourStep) => {
    if (typeof step.openSectionAdd === 'boolean') {
      sectionControlsRef.current?.setShowAdd(step.openSectionAdd);
    }
    const dev = deviceControlsRef.current;
    if (dev) {
      if (step.tab) dev.setTab(step.tab);
      if (step.threadMode === 'starter') {
        dev.setActiveConversationId(null);
      } else if (
        step.threadMode === 'answer' &&
        dev.firstPopulatedConversationId
      ) {
        dev.setActiveConversationId(dev.firstPopulatedConversationId);
      }
      if (step.ensurePdfOpen) {
        dev.openPdfDrawer();
      }
    }
  }, []);

  const prepareStepAndWait = useCallback(
    async (step: TourStep): Promise<void> => {
      transitionAbortRef.current.aborted = true;
      const token = { aborted: false };
      transitionAbortRef.current = token;

      const needsNavigation = Boolean(
        step.route && pathnameRef.current !== step.route
      );
      if (needsNavigation && step.route) {
        router.push(step.route);
      }
      applyStepUIState(step);

      if (!needsNavigation && !step.targetSelector && !step.fallbackSelector) {
        return;
      }

      const startTime = Date.now();
      const timeoutMs = needsNavigation ? 10000 : 2500;

      await new Promise<void>((resolve) => {
        const check = () => {
          if (token.aborted) {
            resolve();
            return;
          }

          const routeReady = !step.route || pathnameRef.current === step.route;
          if (!routeReady) {
            if (Date.now() - startTime >= timeoutMs) {
              resolve();
              return;
            }
            setTimeout(check, 80);
            return;
          }

          applyStepUIState(step);

          if (!step.targetSelector && !step.fallbackSelector) {
            resolve();
            return;
          }

          const primary = step.targetSelector
            ? document.querySelector<HTMLElement>(step.targetSelector)
            : null;
          if (isElementVisible(primary)) {
            resolve();
            return;
          }

          const elapsed = Date.now() - startTime;
          const fallback = step.fallbackSelector
            ? document.querySelector<HTMLElement>(step.fallbackSelector)
            : null;
          if (elapsed > 600 && isElementVisible(fallback)) {
            resolve();
            return;
          }

          if (elapsed >= timeoutMs) {
            resolve();
            return;
          }
          setTimeout(check, 70);
        };
        setTimeout(check, needsNavigation ? 120 : 40);
      });
    },
    [router, applyStepUIState]
  );

  const launchTourSteps = useCallback(
    (tourSteps: TourStep[], startIndex: number) => {
      transitionAbortRef.current.aborted = true;
      isTransitioningRef.current = false;
      driverRef.current?.destroy();

      const driveSteps: DriveStep[] = tourSteps.map((step, idx) => ({
        // Return undefined (cast via TypeScript) when target is missing so driver.js
        // uses its internal 0x0 dummy element instead of locking document.body.
        element: () =>
          (findVisibleElement(step) ?? undefined) as unknown as Element,
        disableActiveInteraction: false,
        scrollIntoView: { block: 'nearest', inline: 'nearest' },
        popover: {
          title: step.title,
          description: step.description,
          side: step.side ?? 'bottom',
          align: 'center',
          onPopoverRender: (popover, opts) => {
            if (!step.hasDemoAction) return;
            if (popover.wrapper.querySelector('.driver-popover-demo-wrap')) {
              return;
            }

            const wrap = document.createElement('div');
            wrap.className = 'driver-popover-demo-wrap';

            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'driver-popover-demo-btn';
            btn.textContent = 'Load Demo Appliance & Continue →';

            const errText = document.createElement('div');
            errText.style.display = 'none';
            errText.style.marginTop = '6px';
            errText.style.fontSize = '11px';
            errText.style.color = 'var(--destructive)';

            btn.addEventListener('click', async () => {
              btn.disabled = true;
              btn.textContent = 'Loading demo appliance...';
              errText.style.display = 'none';

              try {
                const res = await fetch('/api/demo/seed', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ sectionId: effectiveSectionId }),
                });
                const data = (await res.json()) as {
                  sectionId?: string;
                  deviceId?: string;
                  error?: string;
                };
                if (!res.ok || !data.deviceId) {
                  throw new Error(
                    data.error || 'Could not load demo appliance.'
                  );
                }

                const nextTarget = {
                  sectionId: data.sectionId ?? effectiveSectionId,
                  deviceId: data.deviceId,
                };
                setSeededTarget(nextTarget);
                router.refresh();

                const nextSteps = buildTourSteps({
                  featuredSectionId: nextTarget.sectionId,
                  featuredDeviceId: nextTarget.deviceId,
                });
                const resumeIndex = idx === 0 ? 1 : 4;
                opts.driver.destroy();
                launchTourStepsRef.current?.(nextSteps, resumeIndex);
              } catch (err) {
                btn.disabled = false;
                btn.textContent = 'Load Demo Appliance & Continue →';
                errText.textContent =
                  err instanceof Error
                    ? err.message
                    : 'Could not load demo appliance.';
                errText.style.display = 'block';
              }
            });

            wrap.appendChild(btn);
            wrap.appendChild(errText);
            popover.description.insertAdjacentElement('afterend', wrap);
          },
          onNextClick: (_el, _step, opts) => {
            if (isTransitioningRef.current) return;
            const nextStep = tourSteps[idx + 1];
            if (!nextStep) {
              opts.driver.destroy();
              return;
            }
            isTransitioningRef.current = true;
            const nextBtn = opts.state.popover?.nextButton;
            const originalLabel = nextBtn?.textContent ?? 'Next →';
            if (nextBtn) {
              nextBtn.textContent = 'Loading...';
              nextBtn.disabled = true;
            }

            void prepareStepAndWait(nextStep).then(() => {
              isTransitioningRef.current = false;
              if (nextBtn) {
                nextBtn.textContent = originalLabel;
                nextBtn.disabled = false;
              }
              if (!transitionAbortRef.current.aborted) {
                opts.driver.moveNext();
                setTimeout(() => opts.driver.refresh(), 160);
              }
            });
          },
          onPrevClick: (_el, _step, opts) => {
            if (isTransitioningRef.current) return;
            const prevStep = tourSteps[idx - 1];
            if (!prevStep) return;
            isTransitioningRef.current = true;
            const prevBtn = opts.state.popover?.previousButton;
            const originalLabel = prevBtn?.textContent ?? '← Back';
            if (prevBtn) {
              prevBtn.textContent = 'Loading...';
              prevBtn.disabled = true;
            }

            void prepareStepAndWait(prevStep).then(() => {
              isTransitioningRef.current = false;
              if (prevBtn) {
                prevBtn.textContent = originalLabel;
                prevBtn.disabled = false;
              }
              if (!transitionAbortRef.current.aborted) {
                opts.driver.movePrevious();
                setTimeout(() => opts.driver.refresh(), 160);
              }
            });
          },
        },
      }));

      const isDark =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-color-scheme: dark)').matches;

      const instance = driver({
        steps: driveSteps,
        animate: true,
        duration: 280,
        smoothScroll: true,
        allowClose: true,
        allowKeyboardControl: true,
        overlayColor: isDark ? '#020617' : '#0f172a',
        overlayOpacity: isDark ? 0.74 : 0.52,
        stagePadding: 8,
        stageRadius: 12,
        popoverOffset: 12,
        popoverClass: 'fixit-driver-popover',
        showProgress: true,
        progressText: 'Step {{current}} of {{total}}',
        nextBtnText: 'Next →',
        prevBtnText: '← Back',
        doneBtnText: 'Finish & Explore',
        skipMissingElement: false,
        onDestroyed: () => {
          transitionAbortRef.current.aborted = true;
          isTransitioningRef.current = false;
          driverRef.current = null;
        },
      });

      driverRef.current = instance;
      const targetStep = tourSteps[startIndex];
      if (targetStep) {
        void prepareStepAndWait(targetStep).then(() => {
          if (!transitionAbortRef.current.aborted) {
            instance.drive(startIndex);
            setTimeout(() => instance.refresh(), 160);
          }
        });
      }
    },
    [effectiveSectionId, prepareStepAndWait, router]
  );

  useEffect(() => {
    launchTourStepsRef.current = launchTourSteps;
  }, [launchTourSteps]);

  const closeTour = useCallback(() => {
    markSeen();
    transitionAbortRef.current.aborted = true;
    isTransitioningRef.current = false;
    driverRef.current?.destroy();
    driverRef.current = null;
  }, [markSeen]);

  const startTour = useCallback(
    (startStepId?: string) => {
      markSeen();
      const idx = startStepId
        ? Math.max(
            0,
            steps.findIndex((s) => s.id === startStepId)
          )
        : 0;
      launchTourSteps(steps, idx);
    },
    [markSeen, steps, launchTourSteps]
  );

  // Cleanup driver overlay on unmount
  useEffect(() => {
    return () => {
      transitionAbortRef.current.aborted = true;
      driverRef.current?.destroy();
    };
  }, []);

  return (
    <ProductTourContext.Provider
      value={{
        startTour,
        closeTour,
        registerDeviceControls,
        registerSectionControls,
      }}
    >
      {children}

      {/* First-visit centered stakeholder prompt */}
      <AnimatePresence>
        {showWelcomePrompt && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={markSeen}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[2px]"
          >
            <motion.div
              initial={{ opacity: 0, y: 12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.96 }}
              transition={{ duration: 0.2 }}
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-label="Explore FixIt in 60s"
              className="w-full max-w-[400px] rounded-xl border border-[var(--border)] bg-[var(--card)] text-[var(--card-foreground)] p-5 shadow-2xl space-y-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="h-9 w-9 rounded-lg bg-[var(--accent)]/15 text-[var(--accent)] flex items-center justify-center shrink-0">
                    <Compass className="h-4.5 w-4.5" />
                  </div>
                  <div>
                    <div className="text-sm font-semibold">
                      Explore FixIt in 60s
                    </div>
                    <div className="text-xs text-[var(--muted-foreground)]">
                      Guided stakeholder walkthrough
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={markSeen}
                  aria-label="Dismiss tour prompt"
                  className="p-1 rounded-md text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--muted)] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="text-xs text-[var(--muted-foreground)] leading-relaxed">
                Walk through adding an appliance, finding its manual, picking a
                pre-typed question, and viewing the page-cited AI answer.
              </p>
              <div className="flex items-center justify-end gap-2 pt-1">
                <Button size="sm" variant="ghost" onClick={markSeen}>
                  Explore on my own
                </Button>
                <Button size="sm" variant="accent" onClick={() => startTour()}>
                  <Sparkles className="h-3.5 w-3.5" /> Start Tour
                </Button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </ProductTourContext.Provider>
  );
}
