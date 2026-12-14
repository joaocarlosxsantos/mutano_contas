"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import {
  resolveSettingsSection,
  type SettingsSectionId,
} from "./settings-sections-model";

export interface SettingsSectionItem {
  id: SettingsSectionId;
  label: string;
  content: ReactNode;
}

export function SettingsSections({
  sections,
  ariaLabel,
  initialSection = "geral",
}: {
  sections: SettingsSectionItem[];
  ariaLabel: string;
  initialSection?: SettingsSectionId;
}) {
  const [activeId, setActiveId] = useState<SettingsSectionId>(resolveSettingsSection(initialSection));
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    function syncFeedbackHash() {
      if (typeof window === "undefined" || window.location.hash !== "#feedback") return;
      setActiveId("dados");
      requestAnimationFrame(() => {
        const target = document.getElementById("feedback");
        if (!target) return;
        target.scrollIntoView({ behavior: "smooth", block: "start" });
        target.focus({ preventScroll: true });
      });
    }

    syncFeedbackHash();
    window.addEventListener("hashchange", syncFeedbackHash);
    return () => window.removeEventListener("hashchange", syncFeedbackHash);
  }, []);

  if (sections.length === 0) return null;

  function selectSection(id: SettingsSectionId) {
    setActiveId(id);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("secao", id);
      window.history.replaceState(null, "", url.toString());
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % sections.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + sections.length) % sections.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = sections.length - 1;
    }

    if (nextIndex === null) return;
    event.preventDefault();
    const nextSection = sections[nextIndex];
    if (!nextSection) return;
    selectSection(nextSection.id);
    tabRefs.current[nextIndex]?.focus();
  }

  return (
    <div className="min-w-0">
      <div
        role="tablist"
        aria-label={ariaLabel}
        className="mb-5 flex flex-wrap gap-1.5 border-b border-[var(--border)] pb-3"
      >
        {sections.map((section, index) => {
          const selected = section.id === activeId;
          return (
            <button
              key={section.id}
              ref={(el) => {
                tabRefs.current[index] = el;
              }}
              type="button"
              role="tab"
              id={`settings-tab-${section.id}`}
              aria-selected={selected}
              aria-controls={`settings-panel-${section.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => selectSection(section.id)}
              onKeyDown={(e) => onKeyDown(e, index)}
              className={cn(
                "inline-flex min-h-11 cursor-pointer items-center whitespace-nowrap rounded-[var(--radius-button)] px-3.5 text-[0.8125rem] font-medium transition-[color,background-color,box-shadow] duration-[var(--dur-base)] ease-[var(--ease-out)] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--acento)]",
                selected
                  ? "bg-[var(--surface-2)] text-[var(--text)] ring-1 ring-inset ring-[var(--line-strong)]"
                  : "text-[var(--text-muted)] hover:bg-[var(--surface-2)]/60 hover:text-[var(--text)]",
              )}
            >
              {section.label}
            </button>
          );
        })}
      </div>

      {sections.map((section) => {
        const selected = section.id === activeId;
        return (
          <div
            key={section.id}
            role="tabpanel"
            id={`settings-panel-${section.id}`}
            aria-labelledby={`settings-tab-${section.id}`}
            hidden={!selected}
            className={cn("min-w-0", selected && "t-panel-reveal")}
          >
            {selected ? section.content : null}
          </div>
        );
      })}
    </div>
  );
}
