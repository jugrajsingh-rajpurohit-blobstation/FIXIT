'use client';

import { useEffect, useId, useState } from 'react';
import mermaid from 'mermaid';
import { GitBranch } from 'lucide-react';

export function DiagramViewer({ chart }: { chart?: string }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const [svg, setSvg] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!chart?.trim()) return;
    let active = true;

    async function renderChart() {
      try {
        mermaid.initialize({
          startOnLoad: false,
          theme: 'neutral',
          securityLevel: 'strict',
        });
        const cleaned = chart!
          .replace(/```mermaid/gi, '')
          .replace(/```/g, '')
          .trim();
        const { svg: rendered } = await mermaid.render(`mmd_${uid}`, cleaned);
        if (active) {
          setSvg(rendered);
          setError(null);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Could not render flowchart');
        }
      }
    }

    renderChart();
    return () => {
      active = false;
    };
  }, [chart, uid]);

  if (!chart?.trim()) {
    return (
      <div className="rounded-lg border border-dashed border-[var(--border)] p-6 text-center text-xs text-[var(--muted-foreground)]">
        No diagnostic flowchart was generated for this response.
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-4 space-y-2 overflow-x-auto">
      <div className="text-xs font-semibold text-[var(--muted-foreground)] flex items-center gap-1.5">
        <GitBranch className="h-3.5 w-3.5 text-[var(--accent)]" /> Diagnostic Decision Tree
      </div>
      {error ? (
        <pre className="text-xs font-mono bg-[var(--muted)] p-3 rounded overflow-x-auto">
          {chart}
        </pre>
      ) : (
        <div
          className="flex justify-center [&>svg]:max-w-full [&>svg]:h-auto"
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      )}
    </div>
  );
}
