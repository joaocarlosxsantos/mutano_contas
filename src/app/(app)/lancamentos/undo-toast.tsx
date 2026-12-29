"use client";

import { useEffect, useRef } from "react";
import { RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";

const OPEN_MODAL_SELECTOR =
  'dialog[open], [role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]';
const EDITABLE_TARGET_SELECTOR =
  'input, textarea, select, [contenteditable="true"], [contenteditable=""], [role="combobox"]';

function hasOpenModal(): boolean {
  return Boolean(document.querySelector(OPEN_MODAL_SELECTOR));
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return target.closest(EDITABLE_TARGET_SELECTOR) !== null;
}

export function UndoToast({
  actionKey,
  message,
  undoLabel,
  undoingLabel,
  closeLabel,
  undoing,
  onUndo,
  onDismiss,
  onPause,
  onResume,
  allowEscapeDismiss = false,
  autoFocusUndo = false,
  variant = "floating",
}: {
  actionKey?: string;
  message: string;
  undoLabel: string;
  undoingLabel: string;
  closeLabel: string;
  undoing: boolean;
  onUndo: () => void;
  onDismiss: () => void;
  onPause?: () => void;
  onResume?: () => void;
  allowEscapeDismiss?: boolean;
  autoFocusUndo?: boolean;
  variant?: "floating" | "inline";
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const hoveredRef = useRef(false);
  const focusedRef = useRef(false);
  const isProgrammaticFocusRef = useRef(false);

  useEffect(() => {
    hoveredRef.current = false;
    focusedRef.current = false;
  }, [actionKey]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || undoing) return;

      if (event.key === "Escape") {
        if (variant !== "floating" || !allowEscapeDismiss) return;
        if (hasOpenModal() || isEditableTarget(event.target)) return;
        onDismiss();
        return;
      }

      if (
        (event.ctrlKey || event.metaKey) &&
        !event.shiftKey &&
        !event.altKey &&
        event.key.toLowerCase() === "z"
      ) {
        if (isEditableTarget(event.target)) return;
        if (variant === "floating" && hasOpenModal()) return;
        event.preventDefault();
        onUndo();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [variant, allowEscapeDismiss, undoing, onDismiss, onUndo]);

  useEffect(() => {
    if (!autoFocusUndo) return;
    const focusUndo = () => {
      const btn = containerRef.current?.querySelector<HTMLButtonElement>('[data-undo-action="true"]');
      if (!btn || btn.disabled) return;
      isProgrammaticFocusRef.current = true;
      btn.focus({ preventScroll: true });
      isProgrammaticFocusRef.current = false;
    };
    focusUndo();
    const frame = requestAnimationFrame(() => {
      if (document.activeElement === document.body || document.activeElement === null) {
        focusUndo();
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [autoFocusUndo, actionKey]);

  useEffect(() => {
    if (variant !== "inline") return;
    containerRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [variant, actionKey]);

  const isFloating = variant === "floating";

  return (
    <div
      ref={containerRef}
      role="status"
      aria-live="polite"
      aria-atomic="true"
      data-undo-toast={variant}
      onMouseEnter={() => {
        hoveredRef.current = true;
        onPause?.();
      }}
      onMouseLeave={() => {
        hoveredRef.current = false;
        if (!focusedRef.current) onResume?.();
      }}
      onFocus={() => {
        if (isProgrammaticFocusRef.current) return;
        focusedRef.current = true;
        onPause?.();
      }}
      onBlur={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        focusedRef.current = false;
        if (!hoveredRef.current) onResume?.();
      }}
      className={cn(
        "flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--line-strong)] bg-[var(--surface)] px-3.5 py-2.5 text-sm text-[var(--text)]",
        isFloating
          ? "fixed inset-x-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-50 mx-auto max-w-md shadow-[var(--shadow-overlay)] lg:inset-x-auto lg:bottom-6 lg:left-1/2 lg:w-[min(28rem,calc(100vw-2rem))] lg:-translate-x-1/2"
          : "sticky bottom-0 z-10 mt-3 w-full shadow-[var(--shadow-overlay)]",
      )}
    >
      <span
        title={message}
        className="line-clamp-2 min-w-0 flex-1 break-words [overflow-wrap:anywhere] text-sm leading-snug"
      >
        {message}
      </span>
      <div className="flex shrink-0 items-center gap-1.5">
        <Button
          type="button"
          data-undo-action="true"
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
