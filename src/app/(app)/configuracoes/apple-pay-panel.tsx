"use client";

import { ExternalLink, Smartphone } from "lucide-react";
import { OnboardingMediaSlot } from "@/components/onboarding/media-slot";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/lib/i18n/context";
import { translatePlanning } from "@/lib/i18n/dictionaries/planning";

export const DEFAULT_APPLE_SHORTCUT_URL =
  "https://www.icloud.com/shortcuts/295da05f2ad84f1b869f4618093fad69";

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

export function ApplePayPanel({
  shortcutUrl = process.env.NEXT_PUBLIC_APPLE_SHORTCUT_URL || DEFAULT_APPLE_SHORTCUT_URL,
}: {
  shortcutUrl?: string;
}) {
  const locale = useLocale();
  const validShortcutUrl = resolveAppleShortcutUrl(shortcutUrl);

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
    </div>
  );
}
