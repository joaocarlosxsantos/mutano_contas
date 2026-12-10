import { getIntlLocale, type Locale } from "./i18n/config";
/**
 * Dinheiro no sistema inteiro é Int em CENTAVOS.
 * Nunca use float para somar dinheiro.
 */

export const MAX_CENTS = 2_000_000_000;

const formatters = new Map<string, Intl.NumberFormat>();
function brl(locale: Locale, compact = false) {
  const key = locale + (compact ? "-compact" : "");
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat(getIntlLocale(locale), {
      style: "currency", currency: "BRL",
      ...(compact ? { notation: "compact" as const, maximumFractionDigits: 1 } : {}),
    });
    formatters.set(key, formatter);
  }
  return formatter;
}

/**
 * `Intl.NumberFormat` mostra sinal de menos em `-0` ("-R$ 0,00") mesmo sendo
 * zero de verdade — acontece sempre que alguém inverte um valor pra exibir
 * (`-saldoDevedor`, por exemplo) e o saldo por trás é zero. `-0 || 0` troca
 * o `-0` pelo `0` positivo sem afetar nenhum outro valor.
 */
function noNegativeZero(v: number): number {
  return v || 0;
}

export function formatCents(cents: number, locale: Locale = "pt-BR"): string {
  return brl(locale).format(noNegativeZero((cents ?? 0) / 100));
}

export interface MoneyParts {
  negative: boolean;
  currency: string;
  integer: string;
  decimal: string;
  fraction: string;
}

export function formatCentsParts(cents: number, locale: Locale = "pt-BR"): MoneyParts {
  const safe = noNegativeZero(cents ?? 0);
  const negative = safe < 0;
  const absValue = Math.abs(safe) / 100;
  const parts = brl(locale).formatToParts(absValue);

  let currency = "R$";
  let integer = "";
  let decimal = locale === "en" ? "." : ",";
  let fraction = "00";

  for (const p of parts) {
    if (p.type === "currency") currency = p.value;
    else if (p.type === "integer" || p.type === "group") integer += p.value;
    else if (p.type === "decimal") decimal = p.value;
    else if (p.type === "fraction") fraction = p.value;
  }

  return {
    negative,
    currency,
    integer: integer || "0",
    decimal,
    fraction,
  };
}

export function formatCentsCompact(cents: number, locale: Locale = "pt-BR"): string {
  const v = noNegativeZero((cents ?? 0) / 100);
  return Math.abs(v) >= 10000 ? brl(locale, true).format(v) : brl(locale).format(v);
}

/** Rótulo curto para eixos de gráfico: "R$ 8 mil", "R$ 1,2 mi". */
export function formatAxisCents(cents: number, locale: Locale = "pt-BR"): string {
  const v = noNegativeZero((cents ?? 0) / 100);
  return Math.abs(v) >= 1000 ? brl(locale, true).format(v) : brl(locale).format(v);
}

export function formatCentsPlain(cents: number, locale: Locale = "pt-BR"): string {
  const value = (noNegativeZero(cents ?? 0) / 100).toFixed(2);
  return locale === "en" ? value : value.replace(".", ",");
}

/**
 * Converte texto digitado pelo usuário em centavos.
 * Aceita "1.234,56", "1234.56", "1234", "R$ 1.234,56", "-45,90".
 */
export function parseMoneyToCents(input: string | number | null | undefined): number {
  if (input === null || input === undefined) return 0;
  if (typeof input === "number") return Math.round(input * 100);

  let s = input.trim().replace(/[^\d,.\-]/g, "");
  if (!s) return 0;

  const negative = s.startsWith("-");
  s = s.replace(/-/g, "");

  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");

  if (lastComma > -1 && lastDot > -1) {
    // O separador decimal é o que aparece por último.
    if (lastComma > lastDot) s = s.replace(/\./g, "").replace(",", ".");
    else s = s.replace(/,/g, "");
  } else if (lastComma > -1) {
    // "1234,56" -> decimal;  "1,234" com 3 dígitos -> milhar
    s = s.length - lastComma - 1 === 3 ? s.replace(/,/g, "") : s.replace(",", ".");
  } else if (lastDot > -1) {
    s = s.length - lastDot - 1 === 3 ? s.replace(/\./g, "") : s;
  }

  const value = Number.parseFloat(s);
  if (Number.isNaN(value)) return 0;
  return Math.round(value * 100) * (negative ? -1 : 1);
}

export function pct(part: number, total: number): number {
  if (!total) return 0;
  return Math.round((part / total) * 1000) / 10;
}

/**
 * Converte taxa percentual em pontos-base inteiros (sem ponto flutuante).
 * Ex.: "12,5" -> 1250, "2.35%" -> 235, "0,995" -> 100.
 */
export function parseRateToBps(raw: string): number {
  const normalized = raw.replace(/%/g, "").trim().replace(",", ".");
  const match = /^(\d+)(?:\.(\d*))?$/.exec(normalized);
  if (!match) return 0;

  const intPart = Number.parseInt(match[1], 10);
  if (!Number.isSafeInteger(intPart)) return 0;

  const fracRaw = match[2] ?? "";
  const padded = fracRaw.padEnd(2, "0");
  const frac2 = Number.parseInt(padded.slice(0, 2), 10);
  const roundUp = padded.length > 2 && padded[2] >= "5" ? 1 : 0;

  const bps = intPart * 100 + frac2 + roundUp;
  if (!Number.isSafeInteger(bps) || bps < 0) return 0;
  return Math.min(bps, MAX_CENTS);
}
