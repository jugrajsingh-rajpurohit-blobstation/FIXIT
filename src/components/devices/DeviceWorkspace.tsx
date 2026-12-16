'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import dynamic from 'next/dynamic';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  FileSearch,
  Globe,
  History,
  ImagePlus,
  Loader2,
  MessageSquare,
  Package,
  PlayCircle,
  Plus,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Trash2,
  Upload,
  Video,
} from 'lucide-react';
import type {
  ConversationRecord,
  DeviceRecord,
  ManualCandidateRecord,
  ManualRecord,
  MessageRecord,
  SavedPartRecord,
  SectionRecord,
} from '@/types/database';
import type { PartsSearchResponse } from '@/lib/parts/search';
import type { YouTubeVideoItem } from '@/app/api/videos/search/route';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { StepSequence } from '@/components/solutions/StepSequence';
import { DiagramViewer } from '@/components/solutions/DiagramViewer';
import { AnimatedGuidePlayer } from '@/components/solutions/AnimatedGuidePlayer';
import { PartsComparisonCard } from '@/components/solutions/PartsComparisonCard';

const ManualPageViewer = dynamic(
  () =>
    import('@/components/solutions/ManualPageViewer').then(
      (mod) => mod.ManualPageViewer
    ),
  { ssr: false }
);

type WorkspaceTab = 'chat' | 'manuals' | 'history' | 'parts';
type SolutionViewMode = 'steps' | 'diagram' | 'player' | 'markdown';

export function DeviceWorkspace({
  device,
  section,
  initialManuals,
  initialCandidates,
  initialConversations,
  initialMessages,
  initialSavedParts,
  initialTab = 'chat',
  initialConversationId,
}: {
  device: DeviceRecord;
  section: SectionRecord | null;
  initialManuals: ManualRecord[];
  initialCandidates: ManualCandidateRecord[];
  initialConversations: ConversationRecord[];
  initialMessages: MessageRecord[];
  initialSavedParts: SavedPartRecord[];
  initialTab?: WorkspaceTab;
  initialConversationId?: string;
}) {
  const [tab, setTab] = useState<WorkspaceTab>(initialTab);
  const [manuals, setManuals] = useState<ManualRecord[]>(initialManuals);
  const [candidates, setCandidates] = useState<ManualCandidateRecord[]>(initialCandidates);
  const [conversations, setConversations] =
    useState<ConversationRecord[]>(initialConversations);
  const [messages, setMessages] = useState<MessageRecord[]>(initialMessages);
  const [savedParts, setSavedParts] = useState<SavedPartRecord[]>(initialSavedParts);

  const [activeConversationId, setActiveConversationId] = useState<string | null>(
    initialConversationId ?? initialConversations[0]?.id ?? null
  );

  // Chat state
  const [question, setQuestion] = useState('');
  const [useInternet, setUseInternet] = useState<'auto' | 'always' | 'manual_only'>('auto');
  const [chatImage, setChatImage] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [solutionModeByMsg, setSolutionModeByMsg] = useState<
    Record<string, SolutionViewMode>
  >({});

  // PDF viewer state
  const firstPdfManual = useMemo(
    () => manuals.find((m) => Boolean(m.storage_path))?.id ?? null,
    [manuals]
  );
  const [viewerManualId, setViewerManualId] = useState<string | null>(firstPdfManual);
  const [viewerPage, setViewerPage] = useState<number>(1);
  const [showPdfDrawer, setShowPdfDrawer] = useState<boolean>(Boolean(firstPdfManual));

  // Manual upload & finder state
  const [uploadingPdf, setUploadingPdf] = useState(false);
  const [findingManuals, setFindingManuals] = useState(false);
  const [importingCandidateIds, setImportingCandidateIds] = useState<Set<string>>(
    new Set()
  );
  const [manualBanner, setManualBanner] = useState<string | null>(null);
  const [manualError, setManualError] = useState<string | null>(null);

  // Videos state
  const [videos, setVideos] = useState<YouTubeVideoItem[]>([]);
  const [videoSearchUrl, setVideoSearchUrl] = useState<string | null>(null);
  const [loadingVideos, setLoadingVideos] = useState(false);

  // Parts finder state
  const [partQueryName, setPartQueryName] = useState('');
  const [partQueryNumber, setPartQueryNumber] = useState('');
  const [searchingParts, setSearchingParts] = useState(false);
  const [partResult, setPartResult] = useState<PartsSearchResponse | null>(null);

  // Poll queued/processing manuals every 4 seconds
  useEffect(() => {
    const active = manuals.filter(
      (m) => m.status === 'queued' || m.status === 'processing'
    );
    if (active.length === 0) return;

    const interval = setInterval(async () => {
      const res = await fetch(`/api/devices/${device.id}`).catch(() => null);
      if (res && res.ok) {
        const fresh = await res.json();
        setManuals(fresh.manuals ?? []);
      }
    }, 4000);

    return () => clearInterval(interval);
  }, [manuals, device.id]);

  const activeMessages = useMemo(
    () => messages.filter((m) => m.conversation_id === activeConversationId),
    [messages, activeConversationId]
  );

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) ?? null,
    [conversations, activeConversationId]
  );

  async function refreshDeviceState() {
    const res = await fetch(`/api/devices/${device.id}`);
    if (res.ok) {
      const fresh = await res.json();
      setManuals(fresh.manuals ?? []);
      setCandidates(fresh.candidates ?? []);
      setConversations(fresh.conversations ?? []);
      setMessages(fresh.messages ?? []);
      setSavedParts(fresh.savedParts ?? []);
    }
  }

  async function handleSendQuestion(e?: React.FormEvent, overrideText?: string) {
    if (e) e.preventDefault();
    const prompt = (overrideText ?? question).trim();
    if (!prompt || sending) return;

    setSending(true);
    setChatError(null);

    try {
      let res: Response;
      if (chatImage) {
        const fd = new FormData();
        fd.append('deviceId', device.id);
        if (activeConversationId) fd.append('conversationId', activeConversationId);
        fd.append('message', prompt);
        fd.append('useInternet', useInternet);
        fd.append('image', chatImage);
        res = await fetch('/api/chat', { method: 'POST', body: fd });
      } else {
        res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            deviceId: device.id,
            conversationId: activeConversationId ?? undefined,
            message: prompt,
            useInternet,
          }),
        });
      }

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to generate answer');
      }

      setActiveConversationId(data.conversationId);
      setQuestion('');
      setChatImage(null);

      // Fetch videos related to the query non-blocking
      fetchRepairVideos(prompt);

      await refreshDeviceState();
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setSending(false);
    }
  }

  async function fetchRepairVideos(queryText: string) {
    setLoadingVideos(true);
    try {
      const q = [device.brand, device.model_number, device.category, queryText]
        .filter(Boolean)
        .join(' ')
        .slice(0, 100);
      const res = await fetch(`/api/videos/search?q=${encodeURIComponent(q)}`);
      if (res.ok) {
        const data = await res.json();
        setVideos(data.videos ?? []);
        setVideoSearchUrl(data.fallbackSearchUrl || null);
      }
    } finally {
      setLoadingVideos(false);
    }
  }

  async function handleUploadPdf(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPdf(true);
    setManualError(null);
    setManualBanner(null);

    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('deviceId', device.id);
      fd.append('title', file.name.replace(/\.pdf$/i, ''));
      const res = await fetch('/api/manuals/upload', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload failed');

      setManualBanner(
        data.deduplicated
          ? 'Identical PDF already indexed — linked existing manual.'
          : 'PDF uploaded and queued for RAG extraction & embedding.'
      );
      if (data.manual?.storage_path) {
        setViewerManualId(data.manual.id);
        setShowPdfDrawer(true);
      }
      await refreshDeviceState();
    } catch (err) {
      setManualError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploadingPdf(false);
    }
  }

  async function handleDiscoverManuals() {
    setFindingManuals(true);
    setManualError(null);
    setManualBanner(null);
    try {
      const res = await fetch('/api/manuals/discover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceId: device.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Discovery failed');
      setCandidates(data.candidates ?? []);
      setManualBanner(
        `Found ${(data.candidates ?? []).length} manual & repair candidates.`
      );
    } catch (err) {
      setManualError(err instanceof Error ? err.message : 'Discovery failed');
    } finally {
      setFindingManuals(false);
    }
  }

  async function handleImportCandidate(candidateId: string) {
    if (importingCandidateIds.has(candidateId)) return;
    setImportingCandidateIds((prev) => new Set(prev).add(candidateId));
    setManualError(null);
    try {
      const res = await fetch(`/api/manuals/candidates/${candidateId}/import`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Import failed');
      setManualBanner(
        data.mode === 'existing'
          ? 'Already imported — linked the existing manual.'
          : `Imported candidate (${data.mode}). Indexing into your RAG knowledge base...`
      );
      // Update local state immediately instead of refetching everything
      setCandidates((prev) =>
        prev.map((c) =>
          c.id === candidateId ? { ...c, status: 'imported' } : c
        )
      );
      if (data.manual) {
        setManuals((prev) =>
          prev.some((m) => m.id === data.manual.id)
            ? prev
            : [data.manual, ...prev]
        );
      }
    } catch (err) {
      setManualError(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setImportingCandidateIds((prev) => {
        const next = new Set(prev);
        next.delete(candidateId);
        return next;
      });
    }
  }

  async function handleReindexManual(manualId: string) {
    await fetch(`/api/manuals/${manualId}`, { method: 'POST' });
    await refreshDeviceState();
  }

  async function handleDeleteManual(manualId: string) {
    if (!window.confirm('Delete this manual and its indexed chunks?')) return;
    const res = await fetch(`/api/manuals/${manualId}`, { method: 'DELETE' });
    if (viewerManualId === manualId) setViewerManualId(null);
    if (res.ok) {
      // Remove instantly; background refresh syncs candidate statuses
      setManuals((prev) => prev.filter((m) => m.id !== manualId));
    }
    void refreshDeviceState();
  }

  async function handleToggleConversationStatus(
    convId: string,
    nextStatus: 'open' | 'resolved' | 'archived'
  ) {
    await fetch(`/api/conversations/${convId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: nextStatus }),
    });
    await refreshDeviceState();
  }

  async function handlePartLookup(name: string, partNumber?: string) {
    setTab('parts');
    setPartQueryName(name);
    setPartQueryNumber(partNumber ?? '');
    setSearchingParts(true);
    try {
      const res = await fetch('/api/parts/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          partName: name,
          partNumber: partNumber || null,
          brand: device.brand,
        }),
      });
      if (res.ok) {
        setPartResult(await res.json());
      }
    } finally {
      setSearchingParts(false);
    }
  }

  async function handleDeleteSavedPart(partId: string) {
    await fetch(`/api/parts/save?id=${encodeURIComponent(partId)}`, {
      method: 'DELETE',
    });
    await refreshDeviceState();
  }

  function openManualPage(page: number, manualId?: string) {
    const target = manualId || viewerManualId || firstPdfManual;
    if (target) {
      setViewerManualId(target);
      setViewerPage(page);
      setShowPdfDrawer(true);
    }
  }

  const readyManualCount = manuals.filter((m) => m.status === 'ready').length;

  return (
    <div className="max-w-7xl mx-auto p-4 sm:p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border)] pb-4">
        <div className="space-y-1">
          {section && (
            <Link
              href={`/sections/${section.id}`}
              className="inline-flex items-center gap-1 text-xs text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> {section.name}
            </Link>
          )}
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight">{device.name}</h1>
            {device.model_number && (
              <Badge variant="secondary" className="font-mono">
                {device.model_number}
              </Badge>
            )}
            <Badge variant={readyManualCount > 0 ? 'success' : 'warning'}>
              <BookOpen className="h-3 w-3" />{' '}
              {readyManualCount > 0
                ? `${readyManualCount} manual indexed`
                : 'No manual indexed (Web + iFixit active)'}
            </Badge>
          </div>
          <p className="text-xs text-[var(--muted-foreground)]">
            {[device.brand, device.category, device.serial_number ? `S/N: ${device.serial_number}` : null]
              .filter(Boolean)
              .join(' • ') || 'Workshop device record'}
          </p>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] p-1">
          {(
            [
              { id: 'chat', label: 'Ask AI', icon: MessageSquare },
              { id: 'manuals', label: `Manuals (${manuals.length})`, icon: BookOpen },
              { id: 'history', label: `History (${conversations.length})`, icon: History },
              { id: 'parts', label: `Parts (${savedParts.length})`, icon: Package },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--accent)] text-[var(--accent-foreground)]'
                    : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--muted)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: ASK AI & VISUAL SOLUTIONS */}
      {tab === 'chat' && (
        <div
          className={`grid gap-5 ${
            showPdfDrawer && viewerManualId
              ? 'lg:grid-cols-[240px_1fr_380px]'
              : 'lg:grid-cols-[240px_1fr]'
          }`}
        >
          {/* Thread selector */}
          <Card className="h-fit">
            <CardHeader className="p-3 pb-2 flex flex-row items-center justify-between">
              <CardTitle className="text-xs uppercase tracking-wider text-[var(--muted-foreground)]">
                Issue Threads
              </CardTitle>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setActiveConversationId(null)}
              >
                <Plus className="h-3.5 w-3.5" /> New
              </Button>
            </CardHeader>
            <CardContent className="p-2 space-y-1 max-h-[500px] overflow-y-auto">
              {conversations.length === 0 && (
                <p className="text-xs text-[var(--muted-foreground)] p-2">
                  Ask your first question to start a permanent troubleshooting record.
                </p>
              )}
              {conversations.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setActiveConversationId(c.id)}
                  className={`w-full text-left rounded-lg p-2 text-xs transition-colors cursor-pointer ${
                    c.id === activeConversationId
                      ? 'bg-[var(--accent)]/15 text-[var(--foreground)] font-medium border border-[var(--accent)]/30'
                      : 'hover:bg-[var(--muted)] text-[var(--muted-foreground)]'
                  }`}
                >
                  <div className="truncate">{c.title}</div>
                  <div className="flex items-center justify-between mt-1 text-[10px]">
                    <span>{new Date(c.updated_at).toLocaleDateString('en-GB')}</span>
                    <Badge variant={c.status === 'resolved' ? 'success' : 'secondary'}>
                      {c.status}
                    </Badge>
                  </div>
                </button>
              ))}
            </CardContent>
          </Card>

          {/* Main Conversation + Composer */}
          <div className="flex flex-col space-y-4 min-w-0">
            {activeConversation && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--card)] px-4 py-2.5">
                <div className="min-w-0">
                  <div className="text-sm font-semibold truncate">
                    {activeConversation.title}
                  </div>
                  {activeConversation.issue_summary && (
                    <div className="text-xs text-[var(--muted-foreground)] truncate">
                      Top finding: {activeConversation.issue_summary}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {firstPdfManual && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setShowPdfDrawer((s) => !s)}
                    >
                      <BookOpen className="h-3.5 w-3.5" />{' '}
                      {showPdfDrawer ? 'Hide Manual' : 'Show Manual'}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant={activeConversation.status === 'resolved' ? 'outline' : 'accent'}
                    onClick={() =>
                      handleToggleConversationStatus(
                        activeConversation.id,
                        activeConversation.status === 'resolved' ? 'open' : 'resolved'
                      )
                    }
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {activeConversation.status === 'resolved'
                      ? 'Reopen Issue'
                      : 'Mark Resolved'}
                  </Button>
                </div>
              </div>
            )}

            {/* Message Feed */}
            <div className="space-y-4">
              {activeMessages.length === 0 && (
                <Card className="p-6 space-y-4">
                  <div className="space-y-1">
                    <h3 className="font-semibold text-base">
                      Ask anything about {device.name}
                    </h3>
                    <p className="text-xs text-[var(--muted-foreground)]">
                      Answers combine your uploaded manual (with exact page citations) and live repair guides from iFixit &amp; the web.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {[
                      `How do I start and operate ${device.name}?`,
                      'Explain error codes and troubleshooting steps',
                      'What routine maintenance and cleaning does it need?',
                      'Why is it making a loud noise or failing to run?',
                    ].map((starter) => (
                      <button
                        key={starter}
                        type="button"
                        onClick={() => handleSendQuestion(undefined, starter)}
                        className="rounded-full border border-[var(--border)] bg-[var(--muted)]/50 px-3 py-1.5 text-xs hover:bg-[var(--muted)] cursor-pointer text-left"
                      >
                        {starter}
                      </button>
                    ))}
                  </div>
                </Card>
              )}

              {activeMessages.map((msg) => {
                if (msg.role === 'user') {
                  return (
                    <div key={msg.id} className="flex justify-end">
                      <div className="max-w-xl rounded-xl bg-[var(--primary)] text-[var(--primary-foreground)] px-4 py-3 text-sm space-y-1.5">
                        <p className="whitespace-pre-wrap">{msg.content_markdown}</p>
                        {msg.attachments?.length > 0 && (
                          <div className="text-[11px] opacity-80">
                            Attached: {msg.attachments.map((a) => a.name).join(', ')}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                }

                const mode = solutionModeByMsg[msg.id] ?? 'steps';
                const setMode = (m: SolutionViewMode) =>
                  setSolutionModeByMsg((prev) => ({ ...prev, [msg.id]: m }));

                return (
                  <Card key={msg.id} className="overflow-hidden">
                    <CardHeader className="py-3 px-4 bg-[var(--muted)]/40 border-b border-[var(--border)] flex flex-row flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-semibold">
                        <Sparkles className="h-4 w-4 text-[var(--accent)]" />
                        Grounded Solution
                        {msg.structured_solution?.confidence && (
                          <Badge variant="secondary">
                            {msg.structured_solution.confidence} confidence
                          </Badge>
                        )}
                      </div>
                      {msg.structured_solution && (
                        <div className="flex flex-wrap gap-1">
                          {(
                            [
                              { id: 'steps', label: 'Checklist' },
                              { id: 'diagram', label: 'Flowchart' },
                              { id: 'player', label: 'Visual Player', icon: PlayCircle },
                              { id: 'markdown', label: 'Text' },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setMode(opt.id)}
                              className={`rounded-md px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                                mode === opt.id
                                  ? 'bg-[var(--accent)] text-[var(--accent-foreground)]'
                                  : 'bg-[var(--card)] border border-[var(--border)] text-[var(--muted-foreground)]'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </CardHeader>
                    <CardContent className="p-4 space-y-4">
                      {msg.structured_solution ? (
                        <>
                          {mode === 'steps' && (
                            <StepSequence
                              solution={msg.structured_solution}
                              onOpenManualPage={(page) => openManualPage(page)}
                              onFindPart={handlePartLookup}
                            />
                          )}
                          {mode === 'diagram' && (
                            <DiagramViewer
                              chart={msg.structured_solution.mermaid_flowchart}
                            />
                          )}
                          {mode === 'player' && (
                            <AnimatedGuidePlayer
                              steps={msg.structured_solution.steps}
                            />
                          )}
                          {mode === 'markdown' && (
                            <div className="prose prose-sm dark:prose-invert max-w-none text-xs">
                              <ReactMarkdown remarkPlugins={[remarkGfm]}>
                                {msg.content_markdown}
                              </ReactMarkdown>
                            </div>
                          )}
                        </>
                      ) : (
                        <div className="prose prose-sm dark:prose-invert max-w-none text-xs">
                          <ReactMarkdown remarkPlugins={[remarkGfm]}>
                            {msg.content_markdown}
                          </ReactMarkdown>
                        </div>
                      )}

                      {/* Sources Chips */}
                      {msg.sources?.length > 0 && (
                        <div className="pt-3 border-t border-[var(--border)] space-y-1.5">
                          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
                            Sources Used
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {msg.sources.map((src, idx) =>
                              src.kind === 'manual' && src.page_start ? (
                                <button
                                  key={idx}
                                  type="button"
                                  onClick={() =>
                                    openManualPage(src.page_start!, src.manual_id)
                                  }
                                  className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 hover:underline cursor-pointer"
                                >
                                  <BookOpen className="h-3 w-3" /> {src.label}
                                </button>
                              ) : (
                                <a
                                  key={idx}
                                  href={src.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--muted)]/50 px-2.5 py-0.5 text-[11px] hover:underline"
                                >
                                  <Globe className="h-3 w-3 text-[var(--accent)]" />
                                  {src.domain || src.label}
                                  <ExternalLink className="h-2.5 w-2.5" />
                                </a>
                              )
                            )}
                          </div>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </div>

            {/* Repair Videos Bar */}
            {(videos.length > 0 || videoSearchUrl || loadingVideos) && (
              <Card>
                <CardHeader className="py-3 px-4">
                  <CardTitle className="text-xs flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <Video className="h-4 w-4 text-red-500" /> Related Repair Videos
                    </span>
                    {videoSearchUrl && (
                      <a
                        href={videoSearchUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[11px] text-[var(--accent)] hover:underline inline-flex items-center gap-1"
                      >
                        Search YouTube <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </CardTitle>
                </CardHeader>
                {videos.length > 0 && (
                  <CardContent className="px-4 pb-4 grid sm:grid-cols-2 gap-2.5">
                    {videos.map((v) => (
                      <a
                        key={v.videoId}
                        href={v.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-2.5 rounded-lg border border-[var(--border)] p-2 hover:bg-[var(--muted)]/40 text-xs"
                      >
                        {v.thumbnailUrl && (
                          <Image
                            src={v.thumbnailUrl}
                            alt={v.title}
                            width={80}
                            height={48}
                            className="h-12 w-20 object-cover rounded shrink-0"
                          />
                        )}
                        <div className="min-w-0">
                          <div className="font-medium line-clamp-2">{v.title}</div>
                          <div className="text-[11px] text-[var(--muted-foreground)] truncate">
                            {v.channelTitle}
                          </div>
                        </div>
                      </a>
                    ))}
                  </CardContent>
                )}
              </Card>
            )}

            {/* Question Composer */}
            <Card>
              <CardContent className="p-3 space-y-2.5">
                <form onSubmit={handleSendQuestion} className="space-y-2.5">
                  <div className="flex gap-2">
                    <Input
                      value={question}
                      onChange={(e) => setQuestion(e.target.value)}
                      placeholder="Ask how to operate, decode an error, or repair an issue..."
                      disabled={sending}
                    />
                    <Button type="submit" variant="accent" disabled={sending || !question.trim()}>
                      {sending ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Send className="h-4 w-4" />
                      )}
                      Ask
                    </Button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <label className="text-[var(--muted-foreground)]">Retrieval:</label>
                      <select
                        value={useInternet}
                        onChange={(e) =>
                          setUseInternet(
                            e.target.value as 'auto' | 'always' | 'manual_only'
                          )
                        }
                        className="rounded-md border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-xs"
                      >
                        <option value="auto">Auto (Manual + Web when needed)</option>
                        <option value="always">Always fuse Manual + Web</option>
                        <option value="manual_only">Manual Only</option>
                      </select>
                    </div>

                    <label className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] px-2.5 py-1 cursor-pointer hover:bg-[var(--muted)]">
                      <ImagePlus className="h-3.5 w-3.5 text-[var(--accent)]" />
                      <span>{chatImage ? chatImage.name : 'Attach issue photo'}</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="hidden"
                        onChange={(e) => setChatImage(e.target.files?.[0] ?? null)}
                      />
                    </label>
                  </div>
                </form>

                {chatError && (
                  <div className="text-xs text-red-500 pt-1">{chatError}</div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Right Split-Pane Manual Page Viewer */}
          {showPdfDrawer && viewerManualId && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
                  Cited Manual Page
                </span>
                <select
                  value={viewerManualId}
                  onChange={(e) => {
                    setViewerManualId(e.target.value);
                    setViewerPage(1);
                  }}
                  className="rounded border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-xs max-w-[200px]"
                >
                  {manuals.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.title}
                      {m.storage_path ? '' : ' (text guide)'}
                    </option>
                  ))}
                </select>
              </div>
              <ManualPageViewer manualId={viewerManualId} initialPage={viewerPage} />
            </div>
          )}
        </div>
      )}

      {/* TAB 2: MANUALS & AUTO-FINDER */}
      {tab === 'manuals' && (
        <div className="grid lg:grid-cols-2 gap-6">
          {/* Uploaded / Indexed Manuals */}
          <div className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Upload PDF Manual</CardTitle>
                <CardDescription>
                  Supports digital and scanned PDFs (up to 25 MB / 400 pages) with automatic OCR fallback.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <label className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-[var(--border)] p-6 text-center cursor-pointer hover:border-[var(--accent)] transition-colors">
                  {uploadingPdf ? (
                    <Loader2 className="h-6 w-6 animate-spin text-[var(--accent)] mb-2" />
                  ) : (
                    <Upload className="h-6 w-6 text-[var(--accent)] mb-2" />
                  )}
                  <span className="text-sm font-medium">
                    {uploadingPdf ? 'Uploading & queuing RAG...' : 'Choose PDF manual to upload'}
                  </span>
                  <span className="text-xs text-[var(--muted-foreground)] mt-1">
                    Duplicate files are automatically deduplicated via SHA-256
                  </span>
                  <input
                    type="file"
                    accept="application/pdf"
                    className="hidden"
                    onChange={handleUploadPdf}
                    disabled={uploadingPdf}
                  />
                </label>

                {manualBanner && (
                  <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
                    {manualBanner}
                  </div>
                )}
                {manualError && (
                  <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-600">
                    {manualError}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Attached Manuals &amp; Guides</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {manuals.length === 0 ? (
                  <p className="text-xs text-[var(--muted-foreground)]">
                    No manuals attached yet. Upload a PDF above or run the Manual Finder on the right.
                  </p>
                ) : (
                  manuals.map((m) => (
                    <div
                      key={m.id}
                      className="rounded-lg border border-[var(--border)] p-3 space-y-2 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-semibold text-sm">{m.title}</div>
                          <div className="text-[var(--muted-foreground)] flex flex-wrap gap-2 mt-0.5">
                            <span>Source: {m.source_type}</span>
                            <span>• {m.page_count} pages</span>
                            <span>• {m.chunk_count} chunks</span>
                            {m.ocr_page_count > 0 && (
                              <span>• {m.ocr_page_count} OCR pages</span>
                            )}
                          </div>
                        </div>
                        <Badge
                          variant={
                            m.status === 'ready'
                              ? 'success'
                              : m.status === 'failed'
                                ? 'danger'
                                : 'warning'
                          }
                        >
                          {m.status}
                        </Badge>
                      </div>

                      {m.error_message && (
                        <div className="text-red-500">{m.error_message}</div>
                      )}

                      <div className="flex flex-wrap gap-2 pt-1">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setViewerManualId(m.id);
                            setViewerPage(1);
                            setShowPdfDrawer(true);
                            setTab('chat');
                          }}
                        >
                          <BookOpen className="h-3.5 w-3.5" /> Open Viewer
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleReindexManual(m.id)}
                        >
                          <RefreshCw className="h-3.5 w-3.5" /> Re-index
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => handleDeleteManual(m.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-[var(--destructive)]" />
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>

          {/* Manual Finder Search Engine */}
          <Card className="h-fit">
            <CardHeader className="flex flex-row items-start justify-between gap-3">
              <div>
                <CardTitle className="text-base flex items-center gap-2">
                  <FileSearch className="h-4 w-4 text-[var(--accent)]" />
                  Internet Manual Finder
                </CardTitle>
                <CardDescription>
                  Searches official domains, iFixit, Internet Archive, and web PDFs using{' '}
                  <strong>{device.brand || 'brand'} {device.model_number || device.name}</strong>, verifies PDF model matches, and imports on confirm.
                </CardDescription>
              </div>
              <Button
                variant="accent"
                size="sm"
                onClick={handleDiscoverManuals}
                disabled={findingManuals}
              >
                {findingManuals ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Search className="h-3.5 w-3.5" />
                )}
                Find Manuals
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {candidates.length === 0 ? (
                <p className="text-xs text-[var(--muted-foreground)]">
                  Click &ldquo;Find Manuals&rdquo; to search across online manual repositories and verify matching PDFs.
                </p>
              ) : (
                candidates.map((cand) => {
                  const isLinkOnly =
                    cand.verification_notes?.includes('Link-only directory');
                  // Derive from live manuals so deleting a manual instantly
                  // restores the import option
                  const isImported = manuals.some(
                    (m) => m.source_url === cand.url
                  );
                  const isImporting = importingCandidateIds.has(cand.id);
                  return (
                    <div
                      key={cand.id}
                      className="rounded-lg border border-[var(--border)] p-3 space-y-2 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-sm truncate">
                            {cand.title}
                          </div>
                          <div className="text-[var(--muted-foreground)] flex flex-wrap items-center gap-1.5 mt-0.5">
                            <span>{cand.domain}</span>
                            <span>• via {cand.provider}</span>
                            <span>• score {Math.round(cand.heuristic_score)}</span>
                          </div>
                        </div>
                        <Badge
                          variant={
                            cand.verified_model_match
                              ? 'success'
                              : isImported
                                ? 'accent'
                                : 'secondary'
                          }
                        >
                          {isImported
                            ? 'Imported'
                            : cand.verified_model_match
                              ? 'Model Verified'
                              : cand.verified
                                ? 'PDF Verified'
                                : cand.status}
                        </Badge>
                      </div>

                      {cand.verification_notes && (
                        <div className="text-[var(--muted-foreground)]">
                          {cand.verification_notes}
                        </div>
                      )}

                      <div className="flex flex-wrap gap-2 pt-1">
                        {!isLinkOnly && !isImported && (
                          <Button
                            size="sm"
                            variant="accent"
                            disabled={isImporting}
                            onClick={() => handleImportCandidate(cand.id)}
                          >
                            {isImporting ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              'Import to RAG'
                            )}
                          </Button>
                        )}
                        <a
                          href={cand.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] px-2.5 py-1 hover:bg-[var(--muted)]"
                        >
                          Open Link <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 3: FULL HISTORY */}
      {tab === 'history' && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Complete Troubleshooting &amp; Repair Log</CardTitle>
            <CardDescription>
              Every question asked, diagnosis summary, and resolution record for {device.name}.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {conversations.length === 0 ? (
              <p className="text-xs text-[var(--muted-foreground)]">
                No conversations logged yet.
              </p>
            ) : (
              conversations.map((conv) => {
                const count = messages.filter((m) => m.conversation_id === conv.id).length;
                return (
                  <div
                    key={conv.id}
                    className="rounded-lg border border-[var(--border)] p-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="font-semibold text-sm">{conv.title}</div>
                      {conv.issue_summary && (
                        <div className="text-[var(--muted-foreground)]">
                          Summary: {conv.issue_summary}
                        </div>
                      )}
                      <div className="text-[var(--muted-foreground)]">
                        {count} messages • Updated {new Date(conv.updated_at).toLocaleString('en-GB')}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant={conv.status === 'resolved' ? 'success' : 'warning'}>
                        {conv.status}
                      </Badge>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setActiveConversationId(conv.id);
                          setTab('chat');
                        }}
                      >
                        Open Thread
                      </Button>
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      )}

      {/* TAB 4: PARTS FINDER */}
      {tab === 'parts' && (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Replacement Parts Finder</CardTitle>
              <CardDescription>
                Searches eBay Browse API &amp; cached shopping feeds plus instant store links (Amazon, eBay, Home Depot, Walmart, RepairClinic).
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (partQueryName.trim()) {
                    handlePartLookup(partQueryName, partQueryNumber);
                  }
                }}
                className="grid sm:grid-cols-[1fr_220px_auto] gap-3"
              >
                <Input
                  required
                  placeholder="Part name (e.g., Drain Pump, Ceiling Fan Capacitor 4.5uF)"
                  value={partQueryName}
                  onChange={(e) => setPartQueryName(e.target.value)}
                />
                <Input
                  placeholder="OEM Part # (optional)"
                  value={partQueryNumber}
                  onChange={(e) => setPartQueryNumber(e.target.value)}
                />
                <Button type="submit" variant="accent" disabled={searchingParts}>
                  {searchingParts ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Search className="h-4 w-4" />
                  )}
                  Search Parts
                </Button>
              </form>

              {partResult && (
                <PartsComparisonCard
                  deviceId={device.id}
                  partName={partResult.partName}
                  partNumber={partResult.partNumber}
                  offers={partResult.offers}
                  deepLinks={partResult.deepLinks}
                  onSaved={refreshDeviceState}
                />
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Saved Parts on Device Record</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {savedParts.length === 0 ? (
                <p className="text-xs text-[var(--muted-foreground)]">
                  No saved parts yet. Search for a part above and click &ldquo;Save to Device&rdquo;.
                </p>
              ) : (
                savedParts.map((sp) => (
                  <div
                    key={sp.id}
                    className="rounded-lg border border-[var(--border)] p-3 flex items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-sm">{sp.part_name}</div>
                      {sp.part_number && (
                        <div className="font-mono text-[var(--muted-foreground)]">
                          OEM #{sp.part_number}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          handlePartLookup(sp.part_name, sp.part_number ?? undefined)
                        }
                      >
                        Refresh Offers
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleDeleteSavedPart(sp.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-[var(--destructive)]" />
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
