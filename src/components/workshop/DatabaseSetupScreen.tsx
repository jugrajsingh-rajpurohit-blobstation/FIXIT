'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Database, Copy, Check, RefreshCw, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export function DatabaseSetupScreen({
  sqlText,
  errorMessage,
}: {
  sqlText: string;
  errorMessage: string | null;
}) {
  const router = useRouter();
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    await navigator.clipboard.writeText(sqlText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-[var(--background)]">
      <Card className="max-w-2xl w-full border-amber-500/40">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-amber-600 dark:text-amber-400">
            <Database className="h-5 w-5" />
            Run One-Time Supabase SQL Migration
          </CardTitle>
          <CardDescription>
            Your Supabase keys are connected, but the database tables and vector functions have not been created yet.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          {errorMessage && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          <ol className="list-decimal pl-5 space-y-2 text-[var(--muted-foreground)]">
            <li>
              Click <strong className="text-[var(--foreground)]">Copy SQL Migration</strong> below.
            </li>
            <li>
              Open your <strong className="text-[var(--foreground)]">Supabase Dashboard → SQL Editor → New query</strong>, paste the SQL, and click <strong className="text-[var(--foreground)]">Run</strong>.
            </li>
            <li>
              Return here and click <strong className="text-[var(--foreground)]">Verify &amp; Open Workshop</strong>.
            </li>
          </ol>

          <pre className="max-h-56 overflow-auto rounded-lg border border-[var(--border)] bg-[var(--muted)] p-3 text-[11px] font-mono text-[var(--foreground)]">
            {sqlText.slice(0, 1400)}
            {'\n\n-- ... (full migration copied via button)'}
          </pre>

          <div className="flex flex-wrap gap-3 pt-1">
            <Button variant="accent" onClick={handleCopy}>
              {copied ? (
                <>
                  <Check className="h-4 w-4" /> Copied Full Migration SQL
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" /> Copy SQL Migration
                </>
              )}
            </Button>
            <Button variant="outline" onClick={() => router.refresh()}>
              <RefreshCw className="h-4 w-4" /> Verify &amp; Open Workshop
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

