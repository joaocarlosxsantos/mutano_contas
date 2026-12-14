"use client";

import { useLocale } from "@/lib/i18n/context";
import { getComponentsTranslator } from "@/lib/i18n/dictionaries/components";

import { useState } from "react";

export function OnboardingMediaSlot({
  src,
  alt,
  caption,
  type = "image",
  transcript,
}: {
  src: string;
  alt: string;
  caption: string;
  type?: "image" | "video";
  transcript?: string;
}) {
  const locale = useLocale();
  const t = getComponentsTranslator(locale);

  const [failed, setFailed] = useState(false);
  return (
    <figure className="overflow-hidden rounded-xl border border-dashed border-[var(--line-strong)] bg-[var(--surface-2)]">
      {failed ? (
        <div className="p-4" role="note">
          <p className="text-sm font-medium text-[var(--text)]">{t("Imagem ou vídeo demonstrativo ainda não disponível")}</p>
          <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">{alt}</p>
        </div>
      ) : type === "video" ? (
        <video className="max-h-64 w-full bg-black" controls preload="metadata" aria-label={alt} onError={() => setFailed(true)}>
          <source src={src} onError={() => setFailed(true)} />
          {t("Seu navegador não consegue reproduzir este vídeo.")}{alt}
        </video>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- media slots intentionally use public assets supplied by the product owner.
        <img src={src} alt={alt} className="max-h-64 w-full object-contain" onError={() => setFailed(true)} />
      )}
      <figcaption className="border-t border-[var(--line)] px-3 py-2 text-xs text-[var(--text-muted)]">{caption}</figcaption>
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
