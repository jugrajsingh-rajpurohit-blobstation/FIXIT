import fs from 'node:fs/promises';
import path from 'node:path';
import Link from 'next/link';
import { AlertTriangle, Terminal } from 'lucide-react';
import { hasSupabaseAdminConfig } from '@/lib/env';
import {
  DEFAULT_WORKSPACE_USER_ID,
  checkDatabaseReady,
  getFeaturedTourTarget,
  listSectionsWithStats,
} from '@/lib/db/workshop';
import { WorkshopShell } from '@/components/workshop/WorkshopShell';
import { DatabaseSetupScreen } from '@/components/workshop/DatabaseSetupScreen';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

export const dynamic = 'force-dynamic';

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  if (!hasSupabaseAdminConfig()) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-[var(--background)]">
        <Card className="max-w-xl w-full border-amber-500/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-amber-600 dark:text-amber-400">
              <AlertTriangle className="h-5 w-5" />
              Supabase Environment Setup Needed
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm text-[var(--muted-foreground)]">
            <p>
              Set your Supabase and Gemini credentials in{' '}
              <code className="px-1.5 py-0.5 rounded bg-[var(--muted)] text-[var(--foreground)]">
                .env
              </code>{' '}
              and run the SQL migration to start using the workshop.
            </p>
            <div className="rounded-lg bg-[var(--muted)] p-3 font-mono text-xs space-y-1 text-[var(--foreground)]">
              <div className="flex items-center gap-1.5 font-semibold">
                <Terminal className="h-3.5 w-3.5" /> Quick Checklist
              </div>
              <div>1. Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY</div>
              <div>2. Set GOOGLE_GENERATIVE_AI_API_KEY</div>
              <div>3. Run supabase/migrations/0001_manual_vectors.sql in SQL Editor</div>
            </div>
            <Link href="/">
              <Button variant="outline">Back to Overview</Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  const dbStatus = await checkDatabaseReady();
  if (!dbStatus.tablesReady) {
    const needsGrantsOnly = (dbStatus.error ?? '')
      .toLowerCase()
      .includes('permission denied');
    const sqlFile = needsGrantsOnly
      ? '0002_no_auth_and_grants.sql'
      : '0001_manual_vectors.sql';
    const sqlPath = path.join(
      process.cwd(),
      'supabase',
      'migrations',
      sqlFile
    );
    const sqlText = await fs.readFile(sqlPath, 'utf8').catch(() => '');
    return (
      <DatabaseSetupScreen sqlText={sqlText} errorMessage={dbStatus.error} />
    );
  }

  const [sections, tourTarget] = await Promise.all([
    listSectionsWithStats(DEFAULT_WORKSPACE_USER_ID),
    getFeaturedTourTarget(DEFAULT_WORKSPACE_USER_ID),
  ]);

  return (
    <WorkshopShell sections={sections} tourTarget={tourTarget}>
      {children}
    </WorkshopShell>
  );
}
