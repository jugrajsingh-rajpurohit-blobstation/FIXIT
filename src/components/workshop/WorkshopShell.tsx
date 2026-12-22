"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Wrench,
  Folder,
  Fan,
  Cpu,
  Menu,
  X,
  Plus,
  BookOpen,
  PanelLeftClose,
  PanelLeftOpen,
  Compass,
} from "lucide-react";
import type { SectionWithStats, TourTarget } from "@/lib/db/workshop";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { ProductTourProvider, useProductTour } from "@/components/tour/ProductTour";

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

function TourRailButton() {
  const tour = useProductTour();
  if (!tour) return null;
  return (
    <button
      type="button"
      onClick={() => tour.startTour()}
      title="Start interactive product tour"
      aria-label="Start interactive product tour"
      className="p-1.5 rounded-md text-[var(--accent)] hover:bg-[var(--accent)]/12 cursor-pointer"
    >
      <Compass className="h-4 w-4" />
    </button>
  );
}

function TourSidebarFooterButton() {
  const tour = useProductTour();
  if (!tour) return null;
  return (
    <button
      type="button"
      onClick={() => tour.startTour()}
      className="w-full flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--muted)]/40 hover:bg-[var(--muted)] px-2.5 py-2 text-xs font-medium transition-colors cursor-pointer"
    >
      <span className="flex items-center gap-2">
        <Compass className="h-3.5 w-3.5 text-[var(--accent)]" />
        Product Tour
      </span>
      <span className="text-[10px] text-[var(--muted-foreground)]">Guide</span>
    </button>
  );
}

export function WorkshopShell({
  sections,
  tourTarget,
  children,
}: {
  sections: SectionWithStats[];
  tourTarget?: TourTarget;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  return (
    <ProductTourProvider
      featuredSectionId={tourTarget?.sectionId ?? sections[0]?.id ?? null}
      featuredDeviceId={tourTarget?.deviceId ?? null}
    >
    <div className="min-h-screen lg:h-screen lg:overflow-hidden flex bg-[var(--background)] text-[var(--foreground)]">
      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Collapsed desktop sidebar rail */}
      {sidebarCollapsed && (
        <aside className="hidden lg:flex w-12 shrink-0 border-r border-[var(--border)] bg-[var(--card)] flex-col items-center py-3 gap-3">
          <Link
            href="/sections"
            title="FixIt Sections"
            className="h-7 w-7 rounded-md bg-[var(--accent)]/15 text-[var(--accent)] flex items-center justify-center"
          >
            <Wrench className="h-4 w-4" />
          </Link>
          <button
            type="button"
            onClick={() => setSidebarCollapsed(false)}
            title="Expand sidebar"
            aria-label="Expand sidebar"
            className="p-1.5 rounded-md text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--muted)] cursor-pointer"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>
          <TourRailButton />
        </aside>
      )}

      {/* Sidebar */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 w-72 lg:w-60 xl:w-64 shrink-0 border-r border-[var(--border)] bg-[var(--card)] flex flex-col transition-transform lg:static lg:translate-x-0",
          sidebarOpen ? "translate-x-0" : "-translate-x-full",
          sidebarCollapsed && "lg:hidden",
        )}
      >
        <div className="h-14 shrink-0 px-4 border-b border-[var(--border)] flex items-center justify-between">
          <Link
            href="/sections"
            className="flex items-center gap-2 font-semibold"
          >
            <div className="h-7 w-7 rounded-md bg-[var(--accent)]/15 text-[var(--accent)] flex items-center justify-center">
              <Wrench className="h-4 w-4" />
            </div>
            <span>FixIt</span>
          </Link>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setSidebarCollapsed(true)}
              title="Collapse sidebar"
              aria-label="Collapse sidebar"
              className="hidden lg:inline-flex p-1.5 rounded-md text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--muted)] cursor-pointer"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
            <button
              type="button"
              className="lg:hidden p-1 text-[var(--muted-foreground)]"
              onClick={() => setSidebarOpen(false)}
            >
              <X className="h-5 w-5" />
            </button>
          </div>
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
        <div className="p-3 border-t border-[var(--border)] space-y-2">
          <TourSidebarFooterButton />
          <div className="flex items-center justify-between gap-2 px-0.5">
            <span className="text-xs text-[var(--muted-foreground)]">
              Workshop Workspace
            </span>
            <Badge variant="success">Live</Badge>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        <header className="h-14 shrink-0 border-b border-[var(--border)] bg-[var(--card)]/70 backdrop-blur px-4 flex items-center justify-between lg:hidden">
          <button
            type="button"
            className="p-1.5 rounded-md border border-[var(--border)]"
            onClick={() => setSidebarOpen(true)}
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="font-semibold text-sm">FixIt</span>
          <TourRailButton />
        </header>
        <main className="flex-1 min-w-0 min-h-0 overflow-y-auto flex flex-col">
          {children}
        </main>
      </div>
    </div>
    </ProductTourProvider>
  );
}
