"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/lib/i18n/context";
import { getComponentsTranslator } from "@/lib/i18n/dictionaries/components";

export function hasNewerSyncTimestamp(
  current: string | null | undefined,
  baseline: string | null | undefined,
): boolean {
  if (!current) return false;
  const currentMs = new Date(current).getTime();
  if (Number.isNaN(currentMs)) return false;
  if (!baseline) return true;
  const baselineMs = new Date(baseline).getTime();
  if (Number.isNaN(baselineMs)) return true;
  return currentMs > baselineMs;
}

export function OpenFinanceSyncBanner({
  initialLastSyncedAt,
}: {
  initialLastSyncedAt: string | null;
}) {
  const locale = useLocale();
  const t = getComponentsTranslator(locale);
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [baseline, setBaseline] = useState<string | null>(initialLastSyncedAt);
  const [latestSync, setLatestSync] = useState<string | null>(null);

  useEffect(() => {
    if (hasNewerSyncTimestamp(initialLastSyncedAt, baseline)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Sync baseline when SSR refresh delivers a newer sync timestamp.
      setBaseline(initialLastSyncedAt);
      if (!hasNewerSyncTimestamp(latestSync, initialLastSyncedAt)) {
        setLatestSync(null);
      }
    }
  }, [initialLastSyncedAt, baseline, latestSync]);

  useEffect(() => {
    function onSyncSeen(event: Event) {
      const next = (event as CustomEvent<{ lastSyncedAt?: string | null }>).detail?.lastSyncedAt;
      if (hasNewerSyncTimestamp(next, baseline)) {
        setLatestSync(next ?? null);
      }
    }
    window.addEventListener("open-finance-sync-seen", onSyncSeen);
    return () => window.removeEventListener("open-finance-sync-seen", onSyncSeen);
  }, [baseline]);

  if (!hasNewerSyncTimestamp(latestSync, baseline)) {
    return null;
  }

  return (
    <aside
      role="status"
      aria-live="polite"
      className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--line)] bg-[var(--surface-2)] px-4 py-3 text-sm text-[var(--text)]"
    >
      <span>{t("Novos registros recebidos do Open Finance.")}</span>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="primary"
          disabled={isPending}
          className="min-h-11 md:min-h-9"
          onClick={() => {
            setBaseline(latestSync);
            setLatestSync(null);
            startTransition(() => router.refresh());
          }}
        >
          {isPending ? t("Atualizando...") : t("Atualizar")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="min-h-11 md:min-h-9 text-[var(--text-muted)]"
          onClick={() => {
            setBaseline(latestSync);
            setLatestSync(null);
          }}
        >
          {t("Dispensar")}
        </Button>
      </div>
    </aside>
  );
}
