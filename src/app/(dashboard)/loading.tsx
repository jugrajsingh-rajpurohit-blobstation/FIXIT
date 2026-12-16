import { Loader2 } from "lucide-react";

export default function DashboardLoading() {
  return (
    <div className="flex-1 flex items-center justify-center p-12">
      <div className="flex flex-col items-center gap-3 text-[var(--muted-foreground)]">
        <Loader2 className="h-6 w-6 animate-spin text-[var(--accent)]" />
        <span className="text-xs">Loading workshop...</span>
      </div>
    </div>
  );
}
