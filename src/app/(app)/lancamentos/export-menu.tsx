"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Download, FileText, ChevronDown } from "lucide-react";
import { useLocale } from "@/lib/i18n/context";
import { getActivityDict } from "@/lib/i18n/dictionaries/activity";

/**
 * CSV leva os filtros ativos da tela (mês ou período, categoria,
 * tipo, busca...) — o que está na lista é o que sai no arquivo.
 */
export function ExportMenu() {
  const locale = useLocale();
  const dict = getActivityDict(locale);
  const [open, setOpen] = useState(false);
  const [alignLeft, setAlignLeft] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const params = useSearchParams();

  useEffect(() => {
    if (!open) return;
    function onClickOutside(e: MouseEvent) {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
    document.addEventListener("mousedown", onClickOutside);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onClickOutside);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function toggleMenu() {
    if (!open && boxRef.current) {
      const rect = boxRef.current.getBoundingClientRect();
      // Evita estouro à esquerda em viewports estreitos (360px) quando o botão quebra de linha
      setAlignLeft(rect.right < 272 && window.innerWidth - rect.left >= 272);
    }
    setOpen((v) => !v);
  }

  const dataParams = new URLSearchParams(params.toString());
  const csvHref = `/api/exportar/lancamentos?${dataParams.toString()}${dataParams.toString() ? "&" : ""}format=csv`;

  return (
    <div className="relative" ref={boxRef}>
      <button
        ref={triggerRef}
        type="button"
        onClick={toggleMenu}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        className="min-h-11 min-w-11 inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[var(--radius-button)] border border-[var(--border)] bg-[var(--surface)] px-3 text-[0.8125rem] font-medium hover:bg-[var(--surface-2)]"
      >
        <Download className="size-3.5" aria-hidden="true" />
        {dict["Exportar"]}
        <ChevronDown className="size-3.5" aria-hidden="true" />
      </button>

      {open ? (
        <div
          id={menuId}
          role="menu"
          data-origin={alignLeft ? "top-left" : "top-right"}
          className={`t-dropdown absolute top-full z-30 mt-2 w-64 max-w-[calc(100vw-2rem)] rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--surface)] p-1.5 shadow-[var(--shadow-overlay)] ${alignLeft ? "left-0" : "right-0"}`}
        >
          <a
            role="menuitem"
            href={csvHref}
            className="flex min-h-11 items-center gap-2.5 rounded-[var(--radius-xs)] px-2.5 py-2 text-[0.8125rem] hover:bg-[var(--surface-2)]"
            onClick={() => setOpen(false)}
          >
            <FileText className="muted size-4" aria-hidden="true" />
            <span>
              {dict["CSV"]}
              <span className="muted block text-xs">{dict["Lançamentos filtrados"]}</span>
            </span>
          </a>
        </div>
      ) : null}
    </div>
  );
}
