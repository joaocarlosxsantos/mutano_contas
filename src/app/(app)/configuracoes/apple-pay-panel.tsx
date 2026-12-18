"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpRight, ExternalLink, RefreshCw, Smartphone } from "lucide-react";
import { OnboardingMediaSlot } from "@/components/onboarding/media-slot";
import { Button } from "@/components/ui/button";
import { SensitiveMoney } from "@/components/ui/money";
import { cn } from "@/lib/cn";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { translatePlanning } from "@/lib/i18n/dictionaries/planning";
import type {
  ExternalIngestEventItem,
  ExternalIngestEventOutcome,
} from "@/server/external-api/ingest-events";

export const DEFAULT_APPLE_SHORTCUT_URL =
  "https://www.icloud.com/shortcuts/de5242516fbc4511b8c360c9aecd9472";

/** Valida que a URL do atalho iCloud usa HTTPS antes de expô-la como link clicável. */
export function resolveAppleShortcutUrl(rawUrl: string | undefined): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

const OUTCOME_BADGES: Record<
  ExternalIngestEventOutcome,
  { labelKey: string; className: string }
> = {
  created: {
    labelKey: "Gravado",
    className: "bg-[var(--color-money-in-soft)] text-[var(--text-in)]",
  },
  duplicate: {
    labelKey: "Duplicado",
    className: "bg-[var(--color-warn-soft)] text-[var(--text-warn)]",
  },
  ignored: {
    labelKey: "Ignorado",
    className: "bg-[var(--color-warn-soft)] text-[var(--text-warn)]",
  },
  invalid_payload: {
    labelKey: "Payload inválido",
    className: "bg-[var(--color-money-out-soft)] text-[var(--text-out)]",
  },
};

const REASON_MESSAGES: Record<string, string> = {
  unmatched_card: "Nenhum cartão cadastrado correspondeu ao nome ou últimos 4 dígitos enviados.",
  ambiguous_card:
    "Mais de um cartão correspondeu ao envio. Inclua os últimos 4 dígitos no nome do cartão em Contas & Categorias.",
  account_not_found: "A conta informada não foi encontrada ou está arquivada.",
  invalid_json: "O corpo enviado pelo atalho não era um JSON válido.",
  invalid_payload: "Faltaram campos obrigatórios ou o valor enviado é inválido.",
};

function formatEventTimestamp(iso: string, locale: Locale): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(locale === "en" ? "en-US" : "pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function ApplePayPanel({
  shortcutUrl = process.env.NEXT_PUBLIC_APPLE_SHORTCUT_URL || DEFAULT_APPLE_SHORTCUT_URL,
  recentEvents = [],
  historyLoadError = false,
}: {
  shortcutUrl?: string;
  recentEvents?: ExternalIngestEventItem[];
  historyLoadError?: boolean;
}) {
  const locale = useLocale();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [hasRefreshed, setHasRefreshed] = useState(false);
  const validShortcutUrl = resolveAppleShortcutUrl(shortcutUrl);

  function handleRefresh() {
    startTransition(() => {
      setHasRefreshed(true);
      router.refresh();
    });
  }

  return (
    <div className="space-y-4 p-4 pt-0">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
            {translatePlanning(locale, "O que faz")}
          </p>
          <p className="mt-1 text-sm leading-relaxed text-[var(--text)]">
            {translatePlanning(
              locale,
              "Envia automaticamente cada compra feita com Apple Pay no iPhone para o Mutano Contas assim que você aproxima o celular.",
            )}
          </p>
        </div>

        <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
            {translatePlanning(locale, "Por que usar")}
          </p>
          <p className="mt-1 text-sm leading-relaxed text-[var(--text)]">
            {translatePlanning(
              locale,
              "Mantém faturas e orçamento atualizados em tempo real sem esperar o banco, e concilia automaticamente quando o Open Finance (Pluggy) sincronizar depois.",
            )}
          </p>
        </div>
      </div>

      <div className="space-y-2 rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-3.5">
        <p className="text-sm font-medium text-[var(--text)]">
          {translatePlanning(locale, "Como configurar")}
        </p>
        <ol className="list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-[var(--text-muted)]">
          <li>
            {translatePlanning(
              locale,
              "Gere um token Bearer no card MCP (Consulta externa) acima e copie o valor completo.",
            )}
          </li>
          <li>
            {translatePlanning(
              locale,
              "Instale o atalho pronto no iPhone pelo botão abaixo e cole o token quando solicitado.",
            )}
          </li>
          <li>
            {translatePlanning(
              locale,
              "No app Atalhos, crie uma Automação de Transação (Carteira / Apple Pay) marcada como Executar Imediatamente.",
            )}
          </li>
          <li>
            {translatePlanning(
              locale,
              "Selecione um ou vários cartões de crédito no iPhone (deixe cartões de Vale-Alimentação desmarcados): o sistema vincula cada compra automaticamente pelo nome do cartão, banco ou últimos 4 dígitos.",
            )}
          </li>
          <li>
            {translatePlanning(
              locale,
              "Se você tiver 2 cartões do mesmo banco, coloque os últimos 4 dígitos no nome do cartão em Contas & Categorias (ex.: Itaú 4321) para evitar confusão.",
            )}
          </li>
        </ol>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        {validShortcutUrl ? (
          <a
            href={validShortcutUrl}
            target="_blank"
            rel="noopener noreferrer"
            referrerPolicy="no-referrer"
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[var(--acento)] px-4 text-sm font-medium text-[var(--on-acento)] transition-[background-color,color,border-color,opacity,transform] duration-150 hover:opacity-90 active:scale-[.98] motion-reduce:transform-none motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)] md:h-10"
          >
            <Smartphone className="size-4 shrink-0" aria-hidden="true" />
            <span>{translatePlanning(locale, "Adicionar Atalho no iPhone")}</span>
            <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
          </a>
        ) : (
          <Button type="button" disabled className="min-h-11">
            <Smartphone className="size-4 shrink-0" aria-hidden="true" />
            <span>{translatePlanning(locale, "Adicionar Atalho no iPhone")}</span>
          </Button>
        )}
      </div>

      {!validShortcutUrl && (
        <p role="note" className="text-xs leading-relaxed text-[var(--text-muted)]">
          {translatePlanning(
            locale,
            "O link direto do atalho para iPhone ainda não está disponível neste ambiente. Enquanto isso, você pode configurar a automação manualmente no app Atalhos usando o token gerado no card acima.",
          )}
        </p>
      )}

      <OnboardingMediaSlot
        type="video"
        src="/onboarding/v-apple-pay.mp4?v=2"
        mobileSrc="/onboarding/v-apple-pay-mobile.mp4?v=2"
        alt={translatePlanning(
          locale,
          "Vídeo demonstrativo mostrando como criar a automação de Transação do Apple Pay no app Atalhos do iPhone e selecionar um ou vários cartões.",
        )}
        caption={translatePlanning(
          locale,
          "Vídeo demonstrativo · Automação Apple Pay no app Atalhos do iPhone (reprodução sob demanda).",
        )}
      />

      <section
        aria-labelledby="apple-pay-recent-events-title"
        className="space-y-3 border-t border-[var(--line)] pt-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h3
              id="apple-pay-recent-events-title"
              className="text-sm font-semibold text-[var(--text)]"
            >
              {translatePlanning(locale, "Últimos envios")}
            </h3>
            <p className="text-xs leading-relaxed text-[var(--text-muted)]">
              {translatePlanning(locale, "Últimas compras recebidas pelo Atalho do iPhone.")}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-11 shrink-0 md:min-h-9"
            disabled={isPending}
            onClick={handleRefresh}
          >
            <RefreshCw
              className={cn("size-3.5 shrink-0", isPending && "animate-spin")}
              aria-hidden="true"
            />
            <span>
              {isPending
                ? translatePlanning(locale, "Atualizando...")
                : translatePlanning(locale, "Atualizar")}
            </span>
          </Button>
        </div>

        <span className="sr-only" aria-live="polite">
          {isPending
            ? translatePlanning(locale, "Atualizando histórico...")
            : hasRefreshed
              ? translatePlanning(locale, "Histórico atualizado.")
              : ""}
        </span>

        {historyLoadError ? (
          <div
            role="alert"
            className="rounded-xl border border-[var(--text-out)]/30 bg-[var(--color-money-out-soft)] p-3.5 text-sm text-[var(--text)]"
          >
            <p className="leading-relaxed">
              {translatePlanning(locale, "Não foi possível carregar os últimos envios agora.")}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-2.5 min-h-11 md:min-h-9"
              disabled={isPending}
              onClick={handleRefresh}
            >
              {translatePlanning(locale, "Tentar novamente")}
            </Button>
          </div>
        ) : recentEvents.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--line)] bg-[var(--surface-2)] p-4 text-sm text-[var(--text-muted)]">
            <p className="font-medium text-[var(--text)]">
              {translatePlanning(locale, "Nenhum envio registrado ainda.")}
            </p>
            <p className="mt-1 text-xs leading-relaxed">
              {translatePlanning(
                locale,
                "Ative a automação no iPhone e faça uma compra com Apple Pay para acompanhar os envios aqui.",
              )}
            </p>
          </div>
        ) : (
          <ul className="space-y-2.5">
            {recentEvents.map((event) => {
              const badge = OUTCOME_BADGES[event.outcome];
              const reasonKey = event.reason ? REASON_MESSAGES[event.reason] : undefined;
              return (
                <li
                  key={event.id}
                  className="min-w-0 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3 text-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span
                        className={cn(
                          "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium",
                          badge.className,
                        )}
                      >
                        {translatePlanning(locale, badge.labelKey)}
                      </span>
                      <time
                        dateTime={event.createdAt}
                        className="text-xs tabular-nums text-[var(--text-muted)]"
                      >
                        {formatEventTimestamp(event.createdAt, locale)}
                      </time>
                    </div>
                    {event.amountCents !== null && (
                      <SensitiveMoney
                        cents={event.amountCents}
                        locale={locale}
                        className="font-semibold tabular-nums text-[var(--text)]"
                      />
                    )}
                  </div>

                  <p className="mt-1.5 min-w-0 break-words font-medium text-[var(--text)]">
                    {event.merchant ?? translatePlanning(locale, "Estabelecimento não informado")}
                  </p>

                  {(event.cardName || event.accountName) && (
                    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-[var(--text-muted)]">
                      {event.cardName && (
                        <span className="min-w-0 break-words">
                          {translatePlanning(locale, "Cartão enviado")}: {event.cardName}
                        </span>
                      )}
                      {event.accountName && (
                        <span className="min-w-0 break-words">
                          {translatePlanning(locale, "Conta vinculada")}: {event.accountName}
                        </span>
                      )}
                    </div>
                  )}

                  {reasonKey && (
                    <p className="mt-1.5 min-w-0 break-words text-xs leading-relaxed text-[var(--text-muted)]">
                      {translatePlanning(locale, reasonKey)}
                    </p>
                  )}

                  {event.transactionId && (
                    <div className="mt-2">
                      <Link
                        href={`/lancamentos#transaction-${event.transactionId}`}
                        className="inline-flex min-h-11 items-center gap-1 text-xs font-medium text-[var(--acento)] underline-offset-4 hover:underline md:min-h-0"
                      >
                        <span>{translatePlanning(locale, "Ver lançamento")}</span>
                        <ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true" />
                      </Link>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
