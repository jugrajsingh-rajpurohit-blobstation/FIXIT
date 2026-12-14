'use client';

import { useState } from 'react';
import { ExternalLink, BookmarkPlus, Check, Loader2, ShoppingCart } from 'lucide-react';
import type { PartOffer } from '@/types/database';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

export function PartsComparisonCard({
  deviceId,
  partName,
  partNumber,
  offers,
  deepLinks,
  onSaved,
}: {
  deviceId: string;
  partName: string;
  partNumber?: string | null;
  offers: PartOffer[];
  deepLinks: Array<{ store: string; url: string }>;
  onSaved?: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  async function handleSave() {
    setSaving(true);
    try {
      const res = await fetch('/api/parts/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deviceId,
          partName,
          partNumber: partNumber || null,
          offers,
        }),
      });
      if (res.ok) {
        setSaved(true);
        onSaved?.();
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader className="pb-3 flex flex-row items-start justify-between gap-3">
        <div>
          <CardTitle className="text-sm flex items-center gap-2">
            <ShoppingCart className="h-4 w-4 text-[var(--accent)]" />
            {partName}
          </CardTitle>
          {partNumber && (
            <Badge variant="secondary" className="mt-1 font-mono">
              OEM #{partNumber}
            </Badge>
          )}
        </div>
        <Button
          size="sm"
          variant={saved ? 'outline' : 'accent'}
          onClick={handleSave}
          disabled={saving || saved}
        >
          {saving ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : saved ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-500" /> Saved
            </>
          ) : (
            <>
              <BookmarkPlus className="h-3.5 w-3.5" /> Save to Device
            </>
          )}
        </Button>
      </CardHeader>
      <CardContent className="space-y-3 text-xs">
        {offers.length > 0 ? (
          <div className="grid sm:grid-cols-2 gap-2">
            {offers.map((offer, i) => (
              <a
                key={i}
                href={offer.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] p-2.5 hover:bg-[var(--muted)]/50 transition-colors"
              >
                <div className="min-w-0">
                  <div className="font-medium truncate">{offer.title}</div>
                  <div className="text-[var(--muted-foreground)] flex items-center gap-1.5 mt-0.5">
                    <span>{offer.store}</span>
                    {offer.condition && <span>• {offer.condition}</span>}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0 font-semibold text-[var(--accent)]">
                  <span>
                    {offer.price
                      ? offer.currency === 'USD'
                        ? `$${offer.price}`
                        : offer.price
                      : 'Check'}
                  </span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </div>
              </a>
            ))}
          </div>
        ) : (
          <p className="text-[var(--muted-foreground)]">
            No live API listings returned (API optional or quota conserved). Use the verified store links below:
          </p>
        )}

        <div className="flex flex-wrap gap-2 pt-1">
          {deepLinks.map((link) => (
            <a
              key={link.store}
              href={link.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--muted)]/40 px-2.5 py-1 text-xs font-medium hover:bg-[var(--muted)]"
            >
              {link.store} <ExternalLink className="h-3 w-3" />
            </a>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
