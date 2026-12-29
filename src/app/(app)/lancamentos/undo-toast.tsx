"use client";

import { useEffect } from "react";
import { RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";

export function UndoToast({
  message,
  undoLabel,
  undoingLabel,
  closeLabel,
  undoing,
  onUndo,
  onDismiss,
  variant = "floating",
}: {
  message: string;
  undoLabel: string;
  undoingLabel: string;
  closeLabel: string;
  undoing: boolean;
  onUndo: () => void;
  onDismiss: () => void;
  variant?: "floating" | "inline";
}) {
  useEffect(() => {
    if (variant !== "floating") return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (document.querySelector("dialog[open]")) return;
      onDismiss();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [variant, onDismiss]);

  const isFloating = variant === "floating";

  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      data-undo-toast={variant}
      className={cn(
        "flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--line-strong)] bg-[var(--surface)] px-3.5 py-2.5 text-sm text-[var(--text)]",
        isFloating
          ? "fixed inset-x-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-50 mx-auto max-w-md shadow-[var(--shadow-overlay)] lg:inset-x-auto lg:bottom-6 lg:left-1/2 lg:w-[min(28rem,calc(100vw-2rem))] lg:-translate-x-1/2"
          : "mt-3 w-full",
      )}
    >
      <span className="min-w-0 flex-1 break-words text-sm leading-snug">
        {message}
      </span>
      <div className="flex shrink-0 items-center gap-1.5">
        <Button
          type="button"
          variant="primary"
          size="sm"
          disabled={undoing}
          onClick={onUndo}
          className="min-h-11 shrink-0 px-3 text-xs md:min-h-9"
        >
          <RotateCcw className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{undoing ? undoingLabel : undoLabel}</span>
        </Button>
        <button
          type="button"
          disabled={undoing}
          onClick={onDismiss}
          aria-label={closeLabel}
          className="inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-2)] hover:text-[var(--text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)] disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none md:min-h-9 md:min-w-9"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
