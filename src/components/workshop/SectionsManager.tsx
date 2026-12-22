'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Plus,
  Wrench,
  BookOpen,
  Fan,
  Cpu,
  Folder,
  Trash2,
  ArrowRight,
  AlertCircle,
} from 'lucide-react';
import type { SectionWithStats } from '@/lib/db/workshop';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Textarea } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';

const ICON_OPTIONS = [
  { value: 'washing-machine', label: 'Appliances' },
  { value: 'wrench', label: 'Garage & Tools' },
  { value: 'fan', label: 'HVAC & Fans' },
  { value: 'cpu', label: 'Electronics' },
  { value: 'folder', label: 'General' },
];

function SectionIcon({ icon }: { icon: string }) {
  switch (icon) {
    case 'washing-machine':
      return <BookOpen className="h-5 w-5" />;
    case 'wrench':
      return <Wrench className="h-5 w-5" />;
    case 'fan':
      return <Fan className="h-5 w-5" />;
    case 'cpu':
      return <Cpu className="h-5 w-5" />;
    default:
      return <Folder className="h-5 w-5" />;
  }
}

export function SectionsManager({
  initialSections,
}: {
  initialSections: SectionWithStats[];
}) {
  const router = useRouter();
  const [sections, setSections] = useState(initialSections);
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('folder');
  const [description, setDescription] = useState('');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setCreating(true);
    setError(null);

    try {
      const res = await fetch('/api/sections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, icon, description }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create section');

      setSections((prev) => [
        ...prev,
        {
          ...data.section,
          device_count: 0,
          manual_count: 0,
          open_issue_count: 0,
        },
      ]);
      setName('');
      setDescription('');
      setShowForm(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create section');
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(sectionId: string, sectionName: string) {
    if (
      !window.confirm(
        `Delete section "${sectionName}" and all its devices, manuals, and history?`
      )
    ) {
      return;
    }

    const res = await fetch(`/api/sections/${sectionId}`, { method: 'DELETE' });
    if (res.ok) {
      setSections((prev) => prev.filter((s) => s.id !== sectionId));
      router.refresh();
    }
  }

  return (
    <div className="w-full max-w-[1600px] mx-auto shrink-0 p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Workshop Sections</h1>
          <p className="text-sm text-[var(--muted-foreground)]">
            Organize appliances, garage equipment, manuals, and repair history by area.
          </p>
        </div>
        <Button
          data-tour="new-section-btn"
          variant="accent"
          onClick={() => setShowForm((v) => !v)}
        >
          <Plus className="h-4 w-4" /> New Section
        </Button>
      </div>

      {showForm && (
        <Card>
          <CardHeader>
            <CardTitle>Create a Section</CardTitle>
            <CardDescription>
              Example: Kitchen, Yard &amp; Garden, Workshop, Car &amp; Garage.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="space-y-4">
              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium">Section Name</label>
                  <Input
                    required
                    placeholder="e.g., Kitchen Appliances"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium">Category Icon</label>
                  <select
                    value={icon}
                    onChange={(e) => setIcon(e.target.value)}
                    className="flex h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 text-sm"
                  >
                    {ICON_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium">Description (optional)</label>
                <Textarea
                  rows={2}
                  placeholder="What devices or tools live in this section?"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>

              {error && (
                <div className="text-xs text-red-500 flex items-center gap-1.5">
                  <AlertCircle className="h-4 w-4" /> {error}
                </div>
              )}

              <div className="flex items-center gap-2">
                <Button type="submit" variant="accent" disabled={creating}>
                  {creating ? 'Saving...' : 'Create Section'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowForm(false)}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {sections.length === 0 ? (
        <Card className="p-8 text-center text-sm text-[var(--muted-foreground)]">
          No workshop sections yet. Click &ldquo;+ New Section&rdquo; above to create your first area (for example, Home Appliances or Garage &amp; Tools).
        </Card>
      ) : (
        <div
          data-tour="sections-grid"
          className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4"
        >
          {sections.map((sec) => (
          <Card
            key={sec.id}
            className="flex flex-col justify-between hover:border-[var(--accent)]/60 transition-colors"
          >
            <CardHeader className="pb-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-lg bg-[var(--accent)]/12 text-[var(--accent)] flex items-center justify-center shrink-0">
                    <SectionIcon icon={sec.icon} />
                  </div>
                  <div>
                    <CardTitle>{sec.name}</CardTitle>
                    <CardDescription className="line-clamp-2 text-xs mt-0.5">
                      {sec.description || 'Devices, manuals, and troubleshooting logs'}
                    </CardDescription>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleDelete(sec.id, sec.name)}
                  className="text-[var(--muted-foreground)] hover:text-[var(--destructive)] p-1 cursor-pointer"
                  title="Delete section"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap gap-2">
                <Badge variant="secondary">{sec.device_count} devices</Badge>
                <Badge variant="secondary">{sec.manual_count} manuals</Badge>
                {sec.open_issue_count > 0 && (
                  <Badge variant="warning">{sec.open_issue_count} open issues</Badge>
                )}
              </div>
              <Link href={`/sections/${sec.id}`} className="block">
                <Button variant="outline" className="w-full justify-between">
                  Open Section <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
            </CardContent>
          </Card>
        ))}
        </div>
      )}
    </div>
  );
}
