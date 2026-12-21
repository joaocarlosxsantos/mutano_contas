"use client";

import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";
import { useLocale } from "@/lib/i18n/context";

export type SheetCloseOptions = { navigateBack?: boolean };
export type SheetCloseFn = (options?: SheetCloseOptions) => boolean;

const SheetCloseContext = createContext<SheetCloseFn>(() => false);
export const useSheetClose = () => useContext(SheetCloseContext);

export type SheetMaxWidth = "sm" | "md" | "lg" | "xl" | "2xl";

const maxWidthClasses: Record<SheetMaxWidth, string> = {
  sm: "max-w-sm",   // 384px - confirmações e alertas
  md: "max-w-md",   // 448px - senhas e diálogos curtos
  lg: "max-w-lg",   // 512px - padrão: lançamentos, transferências
  xl: "max-w-xl",   // 576px - splits e formulários ricos
  "2xl": "max-w-2xl", // 672px - tabelas e integrações complexas
};

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]):not([disabled])';

function isTopmostDialog(dialog: HTMLDialogElement): boolean {
  const openDialogs = document.querySelectorAll("dialog[open]");
  return openDialogs.length > 0 && openDialogs.item(openDialogs.length - 1) === dialog;
}

function getVisibleFocusable(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden",
  );
}

/**
 * Componente modal e sheet compartilhado da aplicação.
 *
 * - No MOBILE (< 768px): renderiza como bottom-sheet (ancorado na base, drag para dispensar, safe-area).
 * - No DESKTOP (>= 768px): renderiza CENTRALIZADO na viewport com overlay backdrop,
 *   largura máxima sensata, rolagem interna se alto, foco preso (focus trap), foco devolvido e suporte a Esc / clique fora.
 */
export function Sheet({
  title,
  children,
  onClose,
  closeDisabled = false,
  role = "dialog",
  describedBy,
  maxWidth = "lg",
}: {
  title: string;
  children?: ReactNode;
  onClose: () => void;
  closeDisabled?: boolean;
  role?: "dialog" | "alertdialog";
  describedBy?: string;
  maxWidth?: SheetMaxWidth;
}) {
  const locale = useLocale();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const closeRef = useRef(onClose);
  const disabledRef = useRef(closeDisabled);
  const requestCloseRef = useRef<(navigateBack?: boolean) => boolean>(() => false);
  const dragStart = useRef<number | null>(null);
  const titleId = useId();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    closeRef.current = onClose;
    disabledRef.current = closeDisabled;
  }, [onClose, closeDisabled]);

  useEffect(() => {
    const dialog = dialogRef.current!;

    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    const previousHistoryState = window.history.state;
    const marker = `sheet-${titleId}`;
    let closing = false;
    let navigatedAway = false;
    let timer: ReturnType<typeof setTimeout>;

    dialog.showModal();

    // Foco inicial acessível: prioriza elemento com autofocus/data-autofocus explícito
    // (ex.: campo de formulário). Se não houver, foca o próprio container do diálogo
    // (com tabindex="-1" e sem anel de foco visual), evitando que o botão "X" de fechar
    // receba o anel de foco/seleção indesejado ao abrir no mobile, preservando :focus-visible via teclado.
    const explicitAutofocus = dialog.querySelector<HTMLElement>("[data-autofocus], [autofocus]");
    if (explicitAutofocus) {
      explicitAutofocus.focus({ preventScroll: true });
    } else {
      dialog.focus({ preventScroll: true });
    }
    dialog.scrollTop = 0;

    // Visual viewport adapt para teclado em navegadores mobile
    const viewport = window.visualViewport;
    function fitKeyboard() {
      if (!viewport || window.matchMedia("(min-width: 768px)").matches) return;
      const isKeyboardOpen = viewport.height < window.innerHeight * 0.85;
      if (isKeyboardOpen) {
        dialog.style.height = `${viewport.height}px`;
        dialog.style.top = `${viewport.offsetTop}px`;
        dialog.style.bottom = "auto";
      } else {
        dialog.style.height = "";
        dialog.style.top = "";
        dialog.style.bottom = "";
      }
      dialog.scrollTop = 0;
    }
    fitKeyboard();
    viewport?.addEventListener("resize", fitKeyboard);
    viewport?.addEventListener("scroll", fitKeyboard);

    document.body.style.overflow = "hidden";
    window.history.pushState({ ...window.history.state, sheet: marker }, "");
    const frame = requestAnimationFrame(() => {
      setVisible(true);
      dialog.scrollTop = 0;
    });

    function dismiss(navigateBack = true): boolean {
      if (closing || disabledRef.current) return false;
      const hasSheetEntry = window.history.state?.sheet === marker;

      if (!navigateBack) {
        closing = true;
        navigatedAway = true;
        if (hasSheetEntry) {
          window.history.replaceState(previousHistoryState, "");
        }
        dialog.close();
        if (document.querySelectorAll("dialog[open]").length === 0) {
          document.body.style.overflow = previousOverflow;
        }
        closeRef.current();
        return hasSheetEntry;
      }

      closing = true;
      setVisible(false);

      if (hasSheetEntry) {
        window.history.back();
      }

      const isDesktop = window.matchMedia("(min-width: 768px)").matches;
      const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const duration = reduceMotion ? 0 : isDesktop ? 150 : 320;

      timer = setTimeout(() => {
        dialog.close();
        closeRef.current();
      }, duration);
      return false;
    }
    requestCloseRef.current = dismiss;

    function onKeyDown(event: KeyboardEvent) {
      if (!isTopmostDialog(dialog)) return;

      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        dismiss();
        return;
      }

      // Focus trap garantido para teclado (acessibilidade WAI-ARIA)
      if (event.key === "Tab") {
        const panel = panelRef.current || dialog;
        const focusable = getVisibleFocusable(panel);
        if (!focusable.length) {
          event.preventDefault();
          return;
        }

        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement as HTMLElement | null;
        const insidePanel = active ? panel.contains(active) : false;

        if (!insidePanel) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        } else if (event.shiftKey && active === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && active === last) {
          event.preventDefault();
          first.focus();
        }
      }
    }

    function onPopState() {
      if (
        window.history.state?.sheet !== marker &&
        isTopmostDialog(dialog)
      ) {
        dismiss(false);
      }
    }

    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("popstate", onPopState);

    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("popstate", onPopState);
      viewport?.removeEventListener("resize", fitKeyboard);
      viewport?.removeEventListener("scroll", fitKeyboard);

      dialog.style.height = "";
      dialog.style.top = "";
      dialog.style.bottom = "";

      dialog.close();

      if (window.history.state?.sheet === marker) {
        window.history.replaceState(previousHistoryState, "");
      }
      if (document.querySelectorAll("dialog[open]").length === 0) {
        document.body.style.overflow = previousOverflow;
      }

      // Devolve o foco ao elemento acionador original apenas se não houve navegação
      if (!navigatedAway) {
        previousFocus?.focus({ preventScroll: true });
      }
    };
  }, [titleId]);

  return (
    <dialog
      ref={dialogRef}
      role={role}
      tabIndex={-1}
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={describedBy}
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        requestCloseRef.current();
      }}
      onClick={(event) => {
        // Clique no backdrop fecha o diálogo
        if (event.target === event.currentTarget) {
          requestCloseRef.current();
        }
      }}
      className={cn(
        "fixed inset-0 z-50 m-0 h-dvh max-h-none w-screen max-w-none overflow-hidden border-0 bg-transparent p-0 text-[var(--text)] outline-none focus:outline-none focus-visible:outline-none",
        "backdrop:bg-black/60 backdrop:backdrop-blur-sm backdrop:transition-[background-color,backdrop-filter] backdrop:duration-[var(--dur-base)]",
        // Mobile: alinha na base (bottom sheet) com respiro para safe-area-inset-top
        "pt-[max(16px,env(safe-area-inset-top))] open:flex open:items-end open:justify-center",
        // Desktop: centraliza perfeitamente no centro da tela com respiro
        "md:p-0 md:px-6 md:py-8 md:open:items-center"
      )}
    >
      <section
        ref={panelRef}
        data-sheet-panel
        className={cn(
          "relative flex w-full min-h-0 flex-col overflow-hidden border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-overlay)]",
          maxWidthClasses[maxWidth] ?? "max-w-lg",
          // Mobile: bottom sheet com altura até 90% da viewport e cantos superiores arredondados
          "max-h-[90%] rounded-t-2xl pb-[max(12px,env(safe-area-inset-bottom))]",
          // Desktop: modal centralizado com cantos arredondados e respiro garantido
          "md:max-h-[min(88dvh,760px)] md:rounded-2xl md:pb-4 md:shadow-2xl",
          // Transição suave
          "transition-[transform,opacity] duration-[var(--dur-sheet)] ease-[var(--ease-out)] motion-reduce:transition-none",
          visible
            ? "translate-y-0 md:duration-[var(--dur-base)] md:scale-100 md:opacity-100"
            : "translate-y-full md:duration-[var(--dur-fast)] md:translate-y-0 md:scale-95 md:opacity-0"
        )}
      >
        {/* Handle de arrastar (somente mobile) e barra de cabeçalho */}
        <div
          className="shrink-0 touch-none px-5 pt-2"
          onPointerDown={(event) => {
            if (window.matchMedia("(min-width: 768px)").matches) return;
            if ((event.target as HTMLElement).closest("button")) return;
            dragStart.current = event.clientY;
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerUp={(event) => {
            if (dragStart.current !== null && event.clientY - dragStart.current > 64) {
              requestCloseRef.current();
            }
            dragStart.current = null;
          }}
          onPointerCancel={() => {
            dragStart.current = null;
          }}
        >
          {/* Barra indicadora de puxar para baixo no mobile */}
          <div
            aria-hidden="true"
            className="mx-auto my-1.5 h-1 w-9 rounded-full bg-[var(--text-subtle)] md:hidden"
          />

          <div className="flex min-h-14 items-center justify-between gap-3 border-b border-[var(--line)] pb-3 pt-1">
            <h2 id={titleId} className="text-heading min-w-0 flex-1 break-words font-semibold tracking-tight text-[var(--text)]">
              {title}
            </h2>
            <button
              type="button"
              aria-label={`${locale === "en" ? "Close" : "Fechar"} ${title}`}
              disabled={closeDisabled}
              onClick={() => requestCloseRef.current()}
              className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-xl text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-2)] hover:text-[var(--text)] focus-visible:outline-2 focus-visible:outline-[var(--acento)] disabled:opacity-50"
            >
              <X aria-hidden="true" className="size-5" />
            </button>
          </div>
        </div>

        {/* Conteúdo com rolagem interna suave quando ultrapassa a altura da viewport */}
        <div data-sheet-content className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-3">
          <SheetCloseContext.Provider value={(options) => requestCloseRef.current(options?.navigateBack ?? true)}>
            {children}
          </SheetCloseContext.Provider>
        </div>
      </section>
    </dialog>
  );
}
