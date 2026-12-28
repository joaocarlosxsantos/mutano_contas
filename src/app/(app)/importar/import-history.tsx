"use client";

import { useState, useTransition } from "react";
import { Trash2 } from "lucide-react";
import { deleteImportBatch } from "@/server/actions/import";
import { formatDate } from "@/lib/dates";
import { cn } from "@/lib/cn";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useLocale } from "@/lib/i18n/context";
import type { Locale } from "@/lib/i18n/config";
import { getActivityDict } from "@/lib/i18n/dictionaries/activity";

type Batch = {
  id: string;
  fileName: string;
  rowCount: number;
  savedRows: number;
  createdAt: string;
  accountName: string;
};

/**
 * Desfazer uma importação errada. O caso comum: a fatura foi importada com a
 * data errada (um bug, ou a conta errada) — em vez de caçar lançamento por
 * lançamento em Lançamentos, apaga o lote inteiro de uma vez e importa de novo.
 */
export function ImportHistory({ batches, locale: propLocale }: { batches: Batch[]; locale?: Locale }) {
  const contextLocale = useLocale();
  const locale = propLocale ?? contextLocale;
  const dict = getActivityDict(locale);
  const [items, setItems] = useState(batches);
  const [syncedBatches, setSyncedBatches] = useState(batches);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();
  const confirm = useConfirm();

  if (batches !== syncedBatches) {
    setSyncedBatches(batches);
    setItems(batches);
  }

  async function remove(batch: Batch) {
    const ok = await confirm({
      title: `${dict["Apagar a importação \""]}${batch.fileName}${dict["\"?"]}`,
      description: `${dict["Os "]}${batch.savedRows}${dict[" lançamento(s) que vieram dela serão excluídos. Isso não pode ser desfeito."]}`,
      confirmLabel: dict["Apagar"],
      tone: "danger",
    });
    if (!ok) return;
    setError(null);
    setPendingId(batch.id);
    start(async () => {
      try {
        const result = await deleteImportBatch(batch.id);
        if (result.error) {
          setError(result.error);
          return;
        }
        setItems((prev) => prev.filter((b) => b.id !== batch.id));
      } catch {
        setError(locale === "en" ? "Could not undo the import. Try again." : "Não foi possível desfazer a importação. Tente novamente.");
      } finally {
        setPendingId(null);
      }
    });
  }

  if (!items.length) return null;

  return (
    <div>
      {error ? <p className="mb-2 text-[0.8125rem] text-[var(--text-out)]">{error}</p> : null}
      <ul className="space-y-3">
        {items.map((b) => (
          <li key={b.id} className={cn("flex items-start gap-2 text-[0.8125rem]", pendingId === b.id && "opacity-50")}>
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{b.fileName}</p>
              <p className="muted text-xs">
                {b.savedRows}{dict[" de "]}{b.rowCount}{dict[" linhas · "]}{b.accountName} · {formatDate(b.createdAt, locale)}
              </p>
            </div>
            <button
              type="button"
              aria-label={`${dict["Apagar importação "]}${b.fileName}`}
              title={dict["Apagar esta importação e os lançamentos que vieram dela"]}
              disabled={pendingId === b.id}
              onClick={() => remove(b)}
              className="inline-flex items-center justify-center min-h-11 min-w-11 muted mt-0.5 shrink-0 cursor-pointer rounded-lg p-2.5 hover:bg-[var(--color-money-out-soft)] hover:text-[var(--text-out)]"
            >
              <Trash2 className="size-4" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
