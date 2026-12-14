"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Wrench,
  Folder,
  Fan,
  Cpu,
  Search,
  Menu,
  X,
  Plus,
  BookOpen,
  MessageSquare,
} from "lucide-react";
import type { SectionWithStats } from "@/lib/db/workshop";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";

function renderSectionIcon(icon: string) {
  switch (icon) {
    case "washing-machine":
      return <BookOpen className="h-4 w-4 shrink-0" />;
    case "wrench":
      return <Wrench className="h-4 w-4 shrink-0" />;
    case "fan":
      return <Fan className="h-4 w-4 shrink-0" />;
    case "cpu":
      return <Cpu className="h-4 w-4 shrink-0" />;
    default:
      return <Folder className="h-4 w-4 shrink-0" />;
  }
}

interface SearchResults {
  devices: Array<{
    id: string;
    section_id: string;
    name: string;
    brand: string | null;
    model_number: string | null;
  }>;
  conversations: Array<{
    id: string;
    device_id: string;
    title: string;
    status: string;
  }>;
  manuals: Array<{
    id: string;
    device_id: string;
    title: string;
    status: string;
  }>;
}

export function WorkshopShell({
  sections,
  children,
}: {
  sections: SectionWithStats[];
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchResults | null>(
    null,
  );

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      return;
    }

    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(trimmed)}`);
        if (res.ok) {
          setSearchResults(await res.json());
        }
      } catch {
        // Ignore transient search failures
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [searchQuery]);

  return (
    <div className="min-h-screen flex bg-[var(--background)] text-[var(--foreground)]">
      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 w-72 border-r border-[var(--border)] bg-[var(--card)] flex flex-col transition-transform lg:static lg:translate-x-0",
          sidebarOpen ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="h-14 px-4 border-b border-[var(--border)] flex items-center justify-between">
          <Link
            href="/sections"
            className="flex items-center gap-2 font-semibold"
          >
            <div className="h-7 w-7 rounded-md bg-[var(--accent)]/15 text-[var(--accent)] flex items-center justify-center">
              <Wrench className="h-4 w-4" />
            </div>
            <span>FixIt</span>
          </Link>
          <button
            type="button"
            className="lg:hidden p-1 text-[var(--muted-foreground)]"
            onClick={() => setSidebarOpen(false)}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Global Search */}
        <div className="p-3 border-b border-[var(--border)] relative">
          <div className="relative">
            <Search className="h-3.5 w-3.5 absolute left-2.5 top-2.5 text-[var(--muted-foreground)]" />
            <Input
              value={searchQuery}
              onChange={(e) => {
                const val = e.target.value;
                setSearchQuery(val);
                if (val.trim().length < 2) setSearchResults(null);
              }}
              placeholder="Search models, manuals, fixes..."
              className="pl-8 h-8 text-xs"
            />
          </div>

          {searchResults &&
            (searchResults.devices.length > 0 ||
              searchResults.conversations.length > 0 ||
              searchResults.manuals.length > 0) && (
              <div className="absolute left-3 right-3 top-12 z-50 rounded-lg border border-[var(--border)] bg-[var(--card)] shadow-lg p-2 max-h-80 overflow-y-auto space-y-2 text-xs">
                {searchResults.devices.map((d) => (
                  <Link
                    key={d.id}
                    href={`/devices/${d.id}`}
                    onClick={() => {
                      setSearchQuery("");
                      setSearchResults(null);
                      setSidebarOpen(false);
                    }}
                    className="block rounded-md px-2 py-1.5 hover:bg-[var(--muted)]"
                  >
                    <div className="font-medium">{d.name}</div>
                    <div className="text-[var(--muted-foreground)]">
                      {[d.brand, d.model_number].filter(Boolean).join(" • ") ||
                        "Device"}
                    </div>
                  </Link>
                ))}
                {searchResults.conversations.map((c) => (
                  <Link
                    key={c.id}
                    href={`/devices/${c.device_id}?conversationId=${c.id}`}
                    onClick={() => {
                      setSearchQuery("");
                      setSearchResults(null);
                      setSidebarOpen(false);
                    }}
                    className="flex items-center gap-1.5 rounded-md px-2 py-1.5 hover:bg-[var(--muted)]"
                  >
                    <MessageSquare className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                    <span className="truncate">{c.title}</span>
                  </Link>
                ))}
                {searchResults.manuals.map((m) => (
                  <Link
                    key={m.id}
                    href={`/devices/${m.device_id}?tab=manuals`}
                    onClick={() => {
                      setSearchQuery("");
                      setSearchResults(null);
                      setSidebarOpen(false);
                    }}
                    className="flex items-center gap-1.5 rounded-md px-2 py-1.5 hover:bg-[var(--muted)]"
                  >
                    <BookOpen className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                    <span className="truncate">{m.title}</span>
                  </Link>
                ))}
              </div>
            )}
        </div>

        {/* Navigation Sections */}
        <nav className="flex-1 overflow-y-auto p-3 space-y-1">
          <div className="px-2 py-1 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
            <span>Sections</span>
            <Link href="/sections" title="Manage Sections">
              <Plus className="h-3.5 w-3.5 hover:text-[var(--foreground)]" />
            </Link>
          </div>

          <Link
            href="/sections"
            onClick={() => setSidebarOpen(false)}
            className={cn(
              "flex items-center justify-between rounded-lg px-2.5 py-2 text-sm transition-colors",
              pathname === "/sections"
                ? "bg-[var(--accent)]/12 text-[var(--accent)] font-medium"
                : "hover:bg-[var(--muted)] text-[var(--foreground)]",
            )}
          >
            <span className="flex items-center gap-2">
              <Folder className="h-4 w-4" />
              All Sections
            </span>
            <span className="text-xs text-[var(--muted-foreground)]">
              {sections.length}
            </span>
          </Link>

          {sections.map((section) => {
            const active = pathname === `/sections/${section.id}`;
            return (
              <Link
                key={section.id}
                href={`/sections/${section.id}`}
                onClick={() => setSidebarOpen(false)}
                className={cn(
                  "flex items-center justify-between rounded-lg px-2.5 py-2 text-sm transition-colors",
                  active
                    ? "bg-[var(--accent)]/12 text-[var(--accent)] font-medium"
                    : "hover:bg-[var(--muted)] text-[var(--foreground)]",
                )}
              >
                <span className="flex items-center gap-2 truncate">
                  {renderSectionIcon(section.icon)}
                  <span className="truncate">{section.name}</span>
                </span>
                <span className="text-xs text-[var(--muted-foreground)]">
                  {section.device_count}
                </span>
              </Link>
            );
          })}
        </nav>

        {/* Footer */}
        <div className="p-3 border-t border-[var(--border)] flex items-center justify-between gap-2">
          <span className="text-xs text-[var(--muted-foreground)]">
            Workshop Workspace
          </span>
          <Badge variant="success">Live</Badge>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 border-b border-[var(--border)] bg-[var(--card)]/70 backdrop-blur px-4 flex items-center justify-between lg:hidden">
          <button
            type="button"
            className="p-1.5 rounded-md border border-[var(--border)]"
            onClick={() => setSidebarOpen(true)}
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="font-semibold text-sm">FixIt</span>
          <div className="w-8" />
        </header>
        <main className="flex-1 min-w-0">{children}</main>
      </div>
    </div>
  );
}
