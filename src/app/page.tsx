import Link from "next/link";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";
import {
  Wrench,
  FileSearch,
  Globe,
  FolderKanban,
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
} from "lucide-react";
import { checkDatabaseReady } from "@/lib/db/workshop";
import { hasSupabaseAdminConfig, hasGeminiConfig } from "@/lib/env";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export default async function HomePage() {
  const supabaseReady = hasSupabaseAdminConfig();
  const geminiReady = hasGeminiConfig();
  const dbReady = supabaseReady
    ? (await checkDatabaseReady()).tablesReady
    : false;

  if (supabaseReady && dbReady) {
    redirect("/sections");
  }

  return (
    <div className="min-h-screen bg-[var(--background)] text-[var(--foreground)] flex flex-col">
      <header className="border-b border-[var(--border)] bg-[var(--card)]/70 backdrop-blur">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5 font-semibold">
            <div className="h-8 w-8 rounded-lg bg-[var(--accent)]/15 text-[var(--accent)] flex items-center justify-center">
              <Wrench className="h-4 w-4" />
            </div>
            <span>FixIt</span>
            <Badge variant="accent">Free-Tier MVP</Badge>
          </div>
          <div className="flex items-center gap-3">
            <Link href="/sections">
              <Button variant="accent" size="sm">
                Open Workshop
                <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl mx-auto px-6 py-14 space-y-12 w-full">
        <section className="max-w-3xl space-y-5">
          <Badge variant="secondary">
            Hybrid Manual RAG + Internet Repair Search
          </Badge>
          <h1 className="text-4xl sm:text-5xl font-bold tracking-tight leading-[1.1]">
            Every product manual, repair answer, and device record in one place.
          </h1>
          <p className="text-lg text-[var(--muted-foreground)] leading-relaxed">
            Upload PDF manuals or just enter a brand and model number. Organize
            devices into sections like{" "}
            <strong className="text-[var(--foreground)]">
              Home Appliances
            </strong>{" "}
            and{" "}
            <strong className="text-[var(--foreground)]">
              Garage &amp; Tools
            </strong>
            , troubleshoot with page-cited manual answers fused with live iFixit
            &amp; web guides, and keep a permanent log of every fix.
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            <Link href="/sections">
              <Button variant="accent" size="lg">
                Enter Workshop <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
          </div>
        </section>

        <Card className="border-amber-500/40 bg-amber-500/5">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-amber-700 dark:text-amber-300">
              <AlertTriangle className="h-5 w-5" />
              Environment Configuration Status
            </CardTitle>
          </CardHeader>
          <CardContent className="grid sm:grid-cols-3 gap-3 text-sm">
            <div className="flex items-center gap-2">
              {supabaseReady ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              ) : (
                <AlertTriangle className="h-4 w-4 text-amber-500" />
              )}
              <span>
                Supabase Keys ({supabaseReady ? "Connected" : "Missing in .env"}
                )
              </span>
            </div>
            <div className="flex items-center gap-2">
              {dbReady ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              ) : (
                <AlertTriangle className="h-4 w-4 text-amber-500" />
              )}
              <span>
                Database Migration (
                {dbReady ? "Ready" : "Run 0001_manual_vectors.sql"})
              </span>
            </div>
            <div className="flex items-center gap-2">
              {geminiReady ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              ) : (
                <AlertTriangle className="h-4 w-4 text-amber-500" />
              )}
              <span>
                Gemini API ({geminiReady ? "Configured" : "Missing API key"})
              </span>
            </div>
          </CardContent>
        </Card>

        <section className="grid md:grid-cols-3 gap-6">
          <Card>
            <CardHeader>
              <FileSearch className="h-6 w-6 text-[var(--accent)] mb-2" />
              <CardTitle>Hybrid PDF RAG Pipeline</CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-[var(--muted-foreground)]">
              Per-page text extraction with Gemini OCR fallback for scanned
              manuals, structure-aware chunking, 768-dim pgvector + full-text
              RRF search, and clickable page citations.
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <Globe className="h-6 w-6 text-[var(--accent)] mb-2" />
              <CardTitle>Manual Finder &amp; Web Repair</CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-[var(--muted-foreground)]">
              Enter a model number (or snap a rating plate photo) to discover,
              score, and verify official PDFs, iFixit guides, and Internet
              Archive manuals—plus live web troubleshooting.
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <FolderKanban className="h-6 w-6 text-[var(--accent)] mb-2" />
              <CardTitle>Sections, Visuals &amp; Parts</CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-[var(--muted-foreground)]">
              Organize into Home Appliances, Garage, HVAC, and custom sections.
              View Mermaid trees, animated step guides with voice narration,
              cited manual pages, and replacement part offers.
            </CardContent>
          </Card>
        </section>
      </main>
    </div>
  );
}
