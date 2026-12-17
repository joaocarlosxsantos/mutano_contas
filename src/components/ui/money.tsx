"use client";

import { useLocale } from "@/lib/i18n/context";
import type { Locale } from "@/lib/i18n/config";
import { getComponentsTranslator } from "@/lib/i18n/dictionaries/components";
import { cn } from "@/lib/cn";
import { formatCents, formatCentsParts } from "@/lib/money";
import { useHideValues } from "@/components/privacy-values";

export interface MoneyProps {
  cents: number;
  tone?: "in" | "out";
  size?: "sm" | "md" | "lg" | "hero";
  className?: string;
}

const SIZE_VARIANTS = {
  sm: "text-[0.8125rem]",
  md: "text-base",
  lg: "text-display leading-none tracking-tight",
  hero: "[--text-hero:clamp(2rem,7vw,3rem)] text-hero font-medium tracking-[-0.035em]",
};

export function Money({ cents, tone, size = "md", className }: MoneyProps) {
  const locale = useLocale();
  const t = getComponentsTranslator(locale);
  const { hidden } = useHideValues();
  const parts = formatCentsParts(cents, locale);
  const isZero = (cents ?? 0) === 0 || Object.is(cents, -0);
  const isNegative = !isZero && (parts.negative || tone === "out");

  const toneClass =
    tone === "in"
      ? "text-[var(--text-in)]"
      : tone === "out"
        ? "text-[var(--text-out)]"
        : "";

  return (
    <span
      data-sensitive-value="true"
      data-masked={hidden ? "true" : undefined}
      className={cn(
        "tnum mono inline-flex min-w-0 max-w-full items-baseline",
        SIZE_VARIANTS[size],
        size === "hero" && "w-full [container-type:inline-size]",
        toneClass,
        className,
      )}
    >
      <span className="sr-only">
        {hidden
          ? t("Valor oculto")
          : isNegative
            ? `${locale === "en" ? "Minus" : "Menos"} ${formatCents(Math.abs(cents), locale)}`
            : formatCents(cents, locale)}
      </span>
      <span
        aria-hidden="true"
        className="inline-flex max-w-full flex-wrap items-baseline"
        style={
          !hidden && size === "hero"
            ? { fontSize: `min(var(--text-hero), calc(100cqw / ${parts.integer.length * 0.6 + 1.75 + (isNegative ? 0.65 : 0)}))` }
            : undefined
        }
      >
        {hidden ? (
          <>
            <span className="mr-1 text-[max(12px,0.5em)] font-normal text-[var(--text-muted)] select-none">
              {parts.currency}
            </span>
            <span className="font-semibold tracking-wider select-none">••••</span>
          </>
        ) : (
          <>
            {isNegative && <span className="mr-0.5 font-medium select-none">−</span>}
            <span className="mr-1 text-[max(12px,0.5em)] font-normal text-[var(--text-muted)] select-none">
              {parts.currency}
            </span>
            <span className="min-w-0 break-all font-semibold">{parts.integer}</span>
            <span className="text-[max(12px,0.5em)] font-normal text-[var(--text-muted)]">
              {`${parts.decimal}${parts.fraction}`}
            </span>
          </>
        )}
      </span>
    </span>
  );
}

export interface SensitiveMoneyProps {
  cents: number;
  prefix?: string;
  suffix?: string;
  className?: string;
  locale?: Locale;
}

export function SensitiveMoney({
  cents,
  prefix = "",
  suffix = "",
  className,
  locale: localeProp,
}: SensitiveMoneyProps) {
  const contextLocale = useLocale();
  const locale = localeProp ?? contextLocale;
  const t = getComponentsTranslator(locale);
  const { hidden } = useHideValues();
  const parts = formatCentsParts(cents, locale);

  return (
    <span
      data-sensitive-value="true"
      data-masked={hidden ? "true" : undefined}
      className={className}
    >
      {hidden ? (
        <>
          <span className="sr-only">{t("Valor oculto")}</span>
          <span aria-hidden="true">{`${prefix}${parts.currency} ••••${suffix}`}</span>
        </>
      ) : (
        `${prefix}${formatCents(cents, locale)}${suffix}`
      )}
    </span>
  );
}
