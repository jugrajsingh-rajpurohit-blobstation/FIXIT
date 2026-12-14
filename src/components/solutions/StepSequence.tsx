'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  CheckSquare,
  Square,
  Wrench,
  BookOpen,
  Globe,
  ShieldAlert,
  Package,
  Info,
} from 'lucide-react';
import type { StructuredSolution } from '@/types/database';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export function StepSequence({
  solution,
  onOpenManualPage,
  onFindPart,
}: {
  solution: StructuredSolution;
  onOpenManualPage?: (page: number) => void;
  onFindPart?: (partName: string, partNumber?: string) => void;
}) {
  const [completed, setCompleted] = useState<Record<number, boolean>>({});

  const toggle = (stepNum: number) => {
    setCompleted((prev) => ({ ...prev, [stepNum]: !prev[stepNum] }));
  };

  const doneCount = solution.steps.filter((s) => completed[s.step_number]).length;

  return (
    <div className="space-y-4 text-sm">
      {solution.safety_warnings.length > 0 && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 space-y-1.5">
          <div className="font-semibold text-amber-700 dark:text-amber-300 flex items-center gap-1.5 text-xs uppercase tracking-wide">
            <AlertTriangle className="h-4 w-4 shrink-0" /> Safety Precautions
          </div>
          <ul className="list-disc pl-5 space-y-1 text-xs text-amber-900 dark:text-amber-200">
            {solution.safety_warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {solution.recommend_professional && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 flex items-start gap-2 text-xs text-red-700 dark:text-red-300">
          <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
          <div>
            <strong>Professional Service Recommended:</strong>{' '}
            {solution.professional_reason ||
              'This repair involves elevated electrical, gas, or sealed-system hazards.'}
          </div>
        </div>
      )}

      {solution.diagnosis_summary.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">
            Likely Causes
          </div>
          <div className="grid gap-2">
            {solution.diagnosis_summary.map((d, i) => (
              <div
                key={i}
                className="rounded-lg border border-[var(--border)] bg-[var(--muted)]/40 p-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-xs">{d.cause}</span>
                  <Badge
                    variant={
                      d.likelihood === 'high'
                        ? 'accent'
                        : d.likelihood === 'medium'
                          ? 'warning'
                          : 'secondary'
                    }
                  >
                    {d.likelihood}
                  </Badge>
                </div>
                <p className="text-xs text-[var(--muted-foreground)] mt-1">
                  {d.explanation}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {solution.tools_required.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="font-semibold text-[var(--muted-foreground)] flex items-center gap-1 mr-1">
            <Wrench className="h-3.5 w-3.5" /> Tools:
          </span>
          {solution.tools_required.map((tool, i) => (
            <Badge key={i} variant="secondary">
              {tool}
            </Badge>
          ))}
        </div>
      )}

      {solution.steps.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs text-[var(--muted-foreground)]">
            <span className="font-semibold uppercase tracking-wide">
              Step-by-Step Checklist
            </span>
            <span>
              {doneCount}/{solution.steps.length} done
            </span>
          </div>
          <div className="space-y-2">
            {solution.steps.map((step) => {
              const isDone = Boolean(completed[step.step_number]);
              return (
                <div
                  key={step.step_number}
                  className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-3 flex items-start gap-3"
                >
                  <button
                    type="button"
                    onClick={() => toggle(step.step_number)}
                    className="mt-0.5 text-[var(--accent)] cursor-pointer shrink-0"
                    aria-label={`Toggle step ${step.step_number}`}
                  >
                    {isDone ? (
                      <CheckSquare className="h-4 w-4" />
                    ) : (
                      <Square className="h-4 w-4 text-[var(--muted-foreground)]" />
                    )}
                  </button>
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={`font-medium text-xs ${
                          isDone ? 'line-through text-[var(--muted-foreground)]' : ''
                        }`}
                      >
                        {step.step_number}. {step.title}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Badge
                          variant={
                            step.source === 'manual'
                              ? 'success'
                              : step.source === 'ifixit'
                                ? 'accent'
                                : 'secondary'
                          }
                        >
                          {step.source === 'manual' ? (
                            <BookOpen className="h-3 w-3" />
                          ) : (
                            <Globe className="h-3 w-3" />
                          )}
                          {step.citation || step.source}
                        </Badge>
                        {step.cited_page && onOpenManualPage && (
                          <button
                            type="button"
                            onClick={() => onOpenManualPage(step.cited_page!)}
                            className="text-[11px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
                          >
                            View p.{step.cited_page}
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="text-xs text-[var(--muted-foreground)] leading-relaxed">
                      {step.instruction}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {solution.needed_parts.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wide text-[var(--muted-foreground)] flex items-center gap-1">
            <Package className="h-3.5 w-3.5" /> Potential Replacement Parts
          </div>
          <div className="grid gap-2">
            {solution.needed_parts.map((part, i) => (
              <div
                key={i}
                className="rounded-lg border border-[var(--border)] bg-[var(--muted)]/30 p-2.5 flex items-center justify-between gap-3"
              >
                <div className="text-xs">
                  <div className="font-medium">
                    {part.name}{' '}
                    {part.part_number && (
                      <code className="px-1 py-0.5 rounded bg-[var(--muted)] text-[11px]">
                        {part.part_number}
                      </code>
                    )}
                  </div>
                  <div className="text-[var(--muted-foreground)]">{part.reason}</div>
                </div>
                {onFindPart && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onFindPart(part.name, part.part_number)}
                  >
                    Find Part
                  </Button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {solution.not_in_manual.length > 0 && (
        <div className="rounded-lg border border-[var(--border)] bg-[var(--muted)]/30 p-2.5 text-xs text-[var(--muted-foreground)] space-y-1">
          <div className="font-medium text-[var(--foreground)] flex items-center gap-1">
            <Info className="h-3.5 w-3.5" /> Not covered in uploaded manual
          </div>
          <ul className="list-disc pl-5 space-y-0.5">
            {solution.not_in_manual.map((gap, i) => (
              <li key={i}>{gap}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
