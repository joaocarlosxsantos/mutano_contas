"use client";

import { useLocale } from "@/lib/i18n/context";
import { getComponentsTranslator } from "@/lib/i18n/dictionaries/components";

import { useEffect, useState } from "react";

export type MediaDeviceVariant = "desktop" | "mobile";

export const MOBILE_MEDIA_QUERY = "(max-width: 767px)";

export function resolveMediaDevice({
  hasMobileSrc,
  isMobileViewport,
  manualDevice,
}: {
  hasMobileSrc: boolean;
  isMobileViewport: boolean;
  manualDevice: MediaDeviceVariant | null;
}): MediaDeviceVariant {
  if (!hasMobileSrc) return "desktop";
  return manualDevice ?? (isMobileViewport ? "mobile" : "desktop");
}

export function resolveMediaSrc({
  src,
  mobileSrc,
  device,
}: {
  src: string;
  mobileSrc?: string;
  device: MediaDeviceVariant;
}): string {
  if (device === "mobile" && mobileSrc) return mobileSrc;
  return src;
}

export function OnboardingMediaSlot({
  src,
  mobileSrc,
  alt,
  caption,
  type = "image",
  transcript,
}: {
  src: string;
  mobileSrc?: string;
  alt: string;
  caption: string;
  type?: "image" | "video";
  transcript?: string;
}) {
  const locale = useLocale();
  const t = getComponentsTranslator(locale);

  const hasMobileSrc = Boolean(mobileSrc);
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const [manualDevice, setManualDevice] = useState<MediaDeviceVariant | null>(null);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  useEffect(() => {
    if (!hasMobileSrc || typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }

    const mediaQuery = window.matchMedia(MOBILE_MEDIA_QUERY);
    const syncViewport = () => setIsMobileViewport(mediaQuery.matches);
    syncViewport();

    if (typeof mediaQuery.addEventListener === "function") {
      mediaQuery.addEventListener("change", syncViewport);
      return () => mediaQuery.removeEventListener("change", syncViewport);
    }

    if (typeof mediaQuery.addListener === "function") {
      mediaQuery.addListener(syncViewport);
      return () => mediaQuery.removeListener(syncViewport);
    }
  }, [hasMobileSrc]);

  const activeDevice = resolveMediaDevice({
    hasMobileSrc,
    isMobileViewport,
    manualDevice,
  });
  const activeSrc = resolveMediaSrc({ src, mobileSrc, device: activeDevice });
  const failed = failedSrc === activeSrc;

  return (
    <figure className="overflow-hidden rounded-xl border border-dashed border-[var(--line-strong)] bg-[var(--surface-2)]">
      {failed ? (
        <div className="p-4" role="note">
          <p className="text-sm font-medium text-[var(--text)]">{t("Imagem ou vídeo demonstrativo ainda não disponível")}</p>
          <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">{alt}</p>
        </div>
      ) : type === "video" ? (
        <video
          key={activeSrc}
          className="max-h-64 w-full bg-black"
          controls
          preload="metadata"
          aria-label={alt}
          onError={() => setFailedSrc(activeSrc)}
        >
          <source src={activeSrc} onError={() => setFailedSrc(activeSrc)} />
          {t("Seu navegador não consegue reproduzir este vídeo.")}{alt}
        </video>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- media slots intentionally use public assets supplied by the product owner.
        <img src={activeSrc} alt={alt} className="max-h-64 w-full object-contain" onError={() => setFailedSrc(activeSrc)} />
      )}
      <figcaption className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] px-3 py-2 text-xs text-[var(--text-muted)]">
        <span>{caption}</span>
        {hasMobileSrc ? (
          <div
            role="group"
            aria-label={t("Versão do vídeo")}
            className="inline-flex shrink-0 items-center rounded-lg border border-[var(--line)] bg-[var(--surface)] p-0.5"
          >
            <button
              type="button"
              aria-pressed={activeDevice === "desktop"}
              onClick={() => setManualDevice("desktop")}
              className={`min-h-11 sm:min-h-8 cursor-pointer rounded-md px-2.5 text-[0.6875rem] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] ${
                activeDevice === "desktop"
                  ? "bg-[var(--acento)] text-[var(--on-acento)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text)]"
              }`}
            >
              {t("Versão computador")}
            </button>
            <button
              type="button"
              aria-pressed={activeDevice === "mobile"}
              onClick={() => setManualDevice("mobile")}
              className={`min-h-11 sm:min-h-8 cursor-pointer rounded-md px-2.5 text-[0.6875rem] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] ${
                activeDevice === "mobile"
                  ? "bg-[var(--acento)] text-[var(--on-acento)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text)]"
              }`}
            >
              {t("Versão celular")}
            </button>
          </div>
        ) : null}
      </figcaption>
      {transcript ? (
        <details className="border-t border-[var(--line)] px-3 py-2 text-xs text-[var(--text-muted)]">
          <summary className="cursor-pointer font-medium text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]">
            {t("Ver resumo e transcrição do vídeo")}
          </summary>
          <p className="mt-2 leading-relaxed">{transcript}</p>
        </details>
      ) : null}
    </figure>
  );
}
