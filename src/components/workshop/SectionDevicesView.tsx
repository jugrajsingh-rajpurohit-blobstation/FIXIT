'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Plus,
  Camera,
  Upload,
  Search,
  Trash2,
  ArrowRight,
  ArrowLeft,
  BookOpen,
  MessageSquare,
  Sparkles,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import type {
  ConversationRecord,
  DeviceRecord,
  ManualRecord,
  SectionRecord,
} from '@/types/database';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Textarea } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';

export function SectionDevicesView({
  section,
  initialDevices,
  manuals,
  conversations,
}: {
  section: SectionRecord;
  initialDevices: DeviceRecord[];
  manuals: Pick<ManualRecord, 'id' | 'device_id' | 'status' | 'title'>[];
  conversations: Pick<
    ConversationRecord,
    'id' | 'device_id' | 'status' | 'title' | 'updated_at'
  >[];
}) {
  const router = useRouter();
  const [devices, setDevices] = useState(initialDevices);
  const [showAdd, setShowAdd] = useState(initialDevices.length === 0);

  const [name, setName] = useState('');
  const [brand, setBrand] = useState('');
  const [modelNumber, setModelNumber] = useState('');
  const [serialNumber, setSerialNumber] = useState('');
  const [category, setCategory] = useState('');
  const [notes, setNotes] = useState('');
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [autoFindManual, setAutoFindManual] = useState(true);

  const [extractingPhoto, setExtractingPhoto] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleNameplateUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setExtractingPhoto(true);
    setError(null);
    setStatusNote('Reading nameplate label with Gemini Vision...');

    try {
      const formData = new FormData();
      formData.append('image', file);
      const res = await fetch('/api/devices/extract-nameplate', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Vision extraction failed');

      const ex = data.extraction;
      if (ex.brand) setBrand(ex.brand);
      if (ex.model_number) setModelNumber(ex.model_number);
      if (ex.serial_number) setSerialNumber(ex.serial_number);
      if (ex.product_type) setCategory(ex.product_type);
      if (ex.suggested_name && !name) setName(ex.suggested_name);
      setStatusNote(
        `Extracted from label (${ex.confidence} confidence). Verify fields before saving.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to inspect image');
      setStatusNote(null);
    } finally {
      setExtractingPhoto(false);
    }
  }

  async function handleCreateDevice(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    setError(null);
    setStatusNote(null);

    try {
      const res = await fetch('/api/devices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          section_id: section.id,
          name,
          brand: brand || null,
          model_number: modelNumber || null,
          serial_number: serialNumber || null,
          category: category || null,
          notes: notes || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to add device');

      const created: DeviceRecord = data.device;
      setDevices((prev) => [created, ...prev]);

      // If user attached a PDF manual, upload immediately
      if (pdfFile) {
        setStatusNote('Uploading PDF manual and queuing RAG indexing...');
        const fd = new FormData();
        fd.append('file', pdfFile);
        fd.append('deviceId', created.id);
        fd.append('title', `${created.name} Manual`);
        await fetch('/api/manuals/upload', { method: 'POST', body: fd });
      } else if (autoFindManual && created.model_number) {
        // Trigger manual finder in background (non-blocking if route isn't ready yet)
        fetch('/api/manuals/discover', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ deviceId: created.id }),
        }).catch(() => {});
      }

      router.push(`/devices/${created.id}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save device');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteDevice(deviceId: string, deviceName: string) {
    if (!window.confirm(`Delete "${deviceName}" and all its manuals and chat logs?`)) {
      return;
    }
    const res = await fetch(`/api/devices/${deviceId}`, { method: 'DELETE' });
    if (res.ok) {
      setDevices((prev) => prev.filter((d) => d.id !== deviceId));
      router.refresh();
    }
  }

  return (
    <div className="max-w-6xl mx-auto p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <Link
            href="/sections"
            className="inline-flex items-center gap-1 text-xs text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Sections
          </Link>
          <h1 className="text-2xl font-bold tracking-tight">{section.name}</h1>
          {section.description && (
            <p className="text-sm text-[var(--muted-foreground)]">{section.description}</p>
          )}
        </div>
        <Button variant="accent" onClick={() => setShowAdd((v) => !v)}>
          <Plus className="h-4 w-4" /> Add Device or Issue
        </Button>
      </div>

      {showAdd && (
        <Card>
          <CardHeader>
            <CardTitle>Add Device or Repair Item</CardTitle>
            <CardDescription>
              Upload a PDF manual, enter Brand &amp; Model Number to auto-find the manual, snap a nameplate sticker photo, or add a generic item (e.g., &ldquo;Ceiling Fan&rdquo;).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {/* Nameplate Photo Extractor */}
            <div className="rounded-lg border border-dashed border-[var(--border)] bg-[var(--muted)]/40 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="text-sm font-medium flex items-center gap-1.5">
                  <Camera className="h-4 w-4 text-[var(--accent)]" />
                  Snap or Upload Nameplate / Rating Label
                </div>
                <p className="text-xs text-[var(--muted-foreground)]">
                  Gemini Vision reads the model and serial number automatically.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-xs font-medium cursor-pointer hover:bg-[var(--muted)]">
                {extractingPhoto ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> Reading label...
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" /> Scan Label Photo
                  </>
                )}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={handleNameplateUpload}
                  disabled={extractingPhoto}
                />
              </label>
            </div>

            {statusNote && (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
                {statusNote}
              </div>
            )}

            <form onSubmit={handleCreateDevice} className="space-y-4">
              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium">Device / Item Name *</label>
                  <Input
                    required
                    placeholder="e.g., LG Washing Machine or Bedroom Ceiling Fan"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium">Brand (optional)</label>
                  <Input
                    placeholder="e.g., LG, Bosch, Whirlpool, Crompton"
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium">Model Number (optional)</label>
                  <Input
                    placeholder="e.g., WM3400CW"
                    value={modelNumber}
                    onChange={(e) => setModelNumber(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium">Serial Number (optional)</label>
                  <Input
                    placeholder="e.g., 109KWZT4P123"
                    value={serialNumber}
                    onChange={(e) => setSerialNumber(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium">Product Category (optional)</label>
                  <Input
                    placeholder="e.g., Front-Load Washer, Ceiling Fan"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium">Attach PDF Manual (optional, max 25 MB)</label>
                  <label className="flex h-9 w-full items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 text-xs cursor-pointer hover:bg-[var(--muted)]">
                    <Upload className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
                    <span className="truncate">
                      {pdfFile ? pdfFile.name : 'Choose PDF manual...'}
                    </span>
                    <input
                      type="file"
                      accept="application/pdf"
                      className="hidden"
                      onChange={(e) => setPdfFile(e.target.files?.[0] ?? null)}
                    />
                  </label>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium">Notes (purchase year, warranty, location)</label>
                <Textarea
                  rows={2}
                  placeholder="Installed in utility room, bought 2024..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>

              {!pdfFile && modelNumber.trim().length > 0 && (
                <label className="flex items-center gap-2 text-xs text-[var(--muted-foreground)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoFindManual}
                    onChange={(e) => setAutoFindManual(e.target.checked)}
                    className="rounded"
                  />
                  <Search className="h-3.5 w-3.5 text-[var(--accent)]" />
                  Automatically search online manual APIs &amp; PDFs for this model number
                </label>
              )}

              {error && (
                <div className="text-xs text-red-500 flex items-center gap-1.5">
                  <AlertCircle className="h-4 w-4" /> {error}
                </div>
              )}

              <div className="flex items-center gap-2">
                <Button type="submit" variant="accent" disabled={saving}>
                  {saving ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" /> Saving...
                    </>
                  ) : (
                    'Save & Open Workspace'
                  )}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowAdd(false)}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {devices.length === 0 ? (
        <Card className="p-8 text-center text-sm text-[var(--muted-foreground)]">
          No devices in this section yet. Add your first appliance, tool, or repair item above.
        </Card>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {devices.map((device) => {
            const devManuals = manuals.filter((m) => m.device_id === device.id);
            const devConvs = conversations.filter((c) => c.device_id === device.id);
            const readyCount = devManuals.filter((m) => m.status === 'ready').length;
            const openIssues = devConvs.filter((c) => c.status === 'open').length;

            return (
              <Card
                key={device.id}
                className="flex flex-col justify-between hover:border-[var(--accent)]/60 transition-colors"
              >
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <CardTitle>{device.name}</CardTitle>
                      <CardDescription className="text-xs mt-1">
                        {[device.brand, device.model_number].filter(Boolean).join(' • ') ||
                          device.category ||
                          'No model number recorded'}
                      </CardDescription>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteDevice(device.id, device.name)}
                      className="text-[var(--muted-foreground)] hover:text-[var(--destructive)] p-1 cursor-pointer"
                      title="Delete device"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex flex-wrap gap-2">
                    <Badge variant={readyCount > 0 ? 'success' : 'secondary'}>
                      <BookOpen className="h-3 w-3" /> {readyCount}/{devManuals.length} manuals ready
                    </Badge>
                    <Badge variant={openIssues > 0 ? 'warning' : 'secondary'}>
                      <MessageSquare className="h-3 w-3" /> {devConvs.length} threads
                    </Badge>
                  </div>
                  <Link href={`/devices/${device.id}`} className="block">
                    <Button variant="outline" className="w-full justify-between">
                      Open Troubleshooting <ArrowRight className="h-4 w-4" />
                    </Button>
                  </Link>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
