import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PrivacyValuesContext } from "@/components/privacy-values";
import type { Locale } from "@/lib/i18n/config";
import type { ExternalIngestEventItem } from "@/server/external-api/ingest-events";

const state = vi.hoisted(() => ({
  locale: "pt-BR" as Locale,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

vi.mock("@/lib/i18n/context", () => ({
  useLocale: () => state.locale,
}));

import { ApplePayPanel, resolveAppleShortcutUrl } from "./apple-pay-panel";

function withPrivacy(hidden: boolean, child: ReactElement) {
  return createElement(
    PrivacyValuesContext.Provider,
    { value: { hidden, hydrated: true, toggle: () => {}, setHidden: () => {} } },
    child,
  );
}

const SAMPLE_EVENTS: ExternalIngestEventItem[] = [
  {
    id: "evt_1",
    outcome: "created",
    reason: null,
    matchedBy: "last4",
    merchant: "Padaria Central",
    cardName: "Itaú 4321",
    amountCents: 4590,
    accountId: "acc_1",
    accountName: "Itaú 4321",
    transactionId: "tx_123",
    createdAt: "2026-12-18T13:30:00.000Z",
  },
  {
    id: "evt_2",
    outcome: "duplicate",
    reason: null,
    matchedBy: "exact",
    merchant: "Uber",
    cardName: "Nubank",
    amountCents: 2350,
    accountId: "acc_2",
    accountName: "Nubank",
    transactionId: "tx_456",
    createdAt: "2026-12-18T12:15:00.000Z",
  },
  {
    id: "evt_3",
    outcome: "ignored",
    reason: "unmatched_card",
    matchedBy: null,
    merchant: "Mercado Bairro",
    cardName: "Cartão Desconhecido",
    amountCents: 8900,
    accountId: null,
    accountName: null,
    transactionId: null,
    createdAt: "2026-12-18T11:00:00.000Z",
  },
  {
    id: "evt_4",
    outcome: "invalid_payload",
    reason: "invalid_json",
    matchedBy: null,
    merchant: null,
    cardName: null,
    amountCents: null,
    accountId: null,
    accountName: null,
    transactionId: null,
    createdAt: "2026-12-18T10:00:00.000Z",
  },
];

describe("resolveAppleShortcutUrl", () => {
  it("aceita apenas URLs https:// válidas", () => {
    expect(resolveAppleShortcutUrl("https://www.icloud.com/shortcuts/abc123")).toBe(
      "https://www.icloud.com/shortcuts/abc123",
    );
    expect(resolveAppleShortcutUrl("  https://www.icloud.com/shortcuts/xyz  ")).toBe(
      "https://www.icloud.com/shortcuts/xyz",
    );
    expect(resolveAppleShortcutUrl("http://www.icloud.com/shortcuts/abc123")).toBeNull();
    expect(resolveAppleShortcutUrl("javascript:alert(1)")).toBeNull();
    expect(resolveAppleShortcutUrl("não-é-url")).toBeNull();
    expect(resolveAppleShortcutUrl("")).toBeNull();
    expect(resolveAppleShortcutUrl(undefined)).toBeNull();
  });
});

describe("ApplePayPanel", () => {
  beforeEach(() => {
    state.locale = "pt-BR";
  });

  it("renderiza explicação multicartão, vídeo e link ativo quando shortcutUrl https:// é fornecida", () => {
    const html = renderToStaticMarkup(
      createElement(ApplePayPanel, {
        shortcutUrl: "https://www.icloud.com/shortcuts/mutano-apple-pay",
      }),
    );

    expect(html).toContain("O que faz");
    expect(html).toContain("Por que usar");
    expect(html).toContain("Como configurar");
    expect(html).toContain("Adicionar Atalho no iPhone");
    expect(html).toContain('href="https://www.icloud.com/shortcuts/mutano-apple-pay"');
    expect(html).toContain("um ou vários cartões");
    expect(html).toContain("últimos 4 dígitos");
    expect(html).toContain("Contas &amp; Categorias");
    expect(html).toContain("Itaú 4321");
    expect(html).toContain('src="/onboarding/v-apple-pay.mp4?v=2"');
    expect(html).not.toContain("NEXT_PUBLIC_APPLE_SHORTCUT_URL");
  });

  it("renderiza botão desabilitado e instrução amigável sem jargão técnico quando não há URL configurada", () => {
    const html = renderToStaticMarkup(
      createElement(ApplePayPanel, {
        shortcutUrl: "",
      }),
    );

    expect(html).toContain("Adicionar Atalho no iPhone");
    expect(html).toContain("disabled");
    expect(html).toContain("app Atalhos");
    expect(html).not.toContain("NEXT_PUBLIC_APPLE_SHORTCUT_URL");
    expect(html).not.toContain("docs/iphone-apple-pay-atalho.md");
    expect(html).not.toContain("/api/external/ingest");
  });

  it("usa o link iCloud oficial como padrão quando shortcutUrl não é informado", () => {
    const html = renderToStaticMarkup(createElement(ApplePayPanel));

    expect(html).toContain("Adicionar Atalho no iPhone");
    expect(html).toContain(
      'href="https://www.icloud.com/shortcuts/de5242516fbc4511b8c360c9aecd9472"',
    );
    expect(html).not.toContain('disabled=""');
  });

  it("renderiza estado vazio na seção Últimos envios", () => {
    const html = renderToStaticMarkup(createElement(ApplePayPanel));

    expect(html).toContain("Últimos envios");
    expect(html).toContain("Atualizar");
    expect(html).toContain("Nenhum envio registrado ainda.");
  });

  it("renderiza estado de erro com role=alert quando historyLoadError é true", () => {
    const html = renderToStaticMarkup(
      createElement(ApplePayPanel, {
        historyLoadError: true,
      }),
    );

    expect(html).toContain('role="alert"');
    expect(html).toContain("Não foi possível carregar os últimos envios agora.");
    expect(html).toContain("Tentar novamente");
  });

  it("renderiza lista com os 4 outcomes, link Ver lançamento e respeita modo privacidade (olhinho)", () => {
    const visibleHtml = renderToStaticMarkup(
      withPrivacy(
        false,
        createElement(ApplePayPanel, {
          recentEvents: SAMPLE_EVENTS,
        }),
      ),
    );

    expect(visibleHtml).toContain("Gravado");
    expect(visibleHtml).toContain("Duplicado");
    expect(visibleHtml).toContain("Ignorado");
    expect(visibleHtml).toContain("Payload inválido");
    expect(visibleHtml).toContain("Padaria Central");
    expect(visibleHtml).toContain("45,90");
    expect(visibleHtml).toContain("23,50");
    expect(visibleHtml).toContain("89,00");
    expect(visibleHtml).toContain('href="/lancamentos#transaction-tx_123"');
    expect(visibleHtml).toContain('href="/lancamentos#transaction-tx_456"');
    expect(visibleHtml).toContain("Ver lançamento");
    expect(visibleHtml).toContain(
      "Nenhum cartão cadastrado correspondeu ao nome ou últimos 4 dígitos enviados.",
    );
    expect(visibleHtml).toContain("O corpo enviado pelo atalho não era um JSON válido.");

    const hiddenHtml = renderToStaticMarkup(
      withPrivacy(
        true,
        createElement(ApplePayPanel, {
          recentEvents: SAMPLE_EVENTS,
        }),
      ),
    );

    expect(hiddenHtml).toContain('data-sensitive-value="true"');
    expect(hiddenHtml).toContain('data-masked="true"');
    expect(hiddenHtml).toContain("Valor oculto");
    expect(hiddenHtml).not.toContain("45,90");
    expect(hiddenHtml).not.toContain("23,50");
    expect(hiddenHtml).not.toContain("89,00");
  });

  it("traduz seção Últimos envios e estados para EN", () => {
    state.locale = "en";
    const listHtml = renderToStaticMarkup(
      withPrivacy(
        false,
        createElement(ApplePayPanel, {
          recentEvents: SAMPLE_EVENTS,
        }),
      ),
    );

    expect(listHtml).toContain("Recent submissions");
    expect(listHtml).toContain("Refresh");
    expect(listHtml).toContain("Recorded");
    expect(listHtml).toContain("Duplicate");
    expect(listHtml).toContain("Ignored");
    expect(listHtml).toContain("Invalid payload");
    expect(listHtml).toContain("View transaction");

    const errorHtml = renderToStaticMarkup(
      createElement(ApplePayPanel, {
        historyLoadError: true,
      }),
    );
    expect(errorHtml).toContain("Could not load recent submissions right now.");
    expect(errorHtml).toContain("Try again");
  });

  it("está integrado na seção conexoes de configuracoes/page.tsx", () => {
    const pageSource = readFileSync(
      join(process.cwd(), "src/app/(app)/configuracoes/page.tsx"),
      "utf8",
    );
    expect(pageSource).toContain('import { ApplePayPanel } from "./apple-pay-panel"');
    expect(pageSource).toContain("<ApplePayPanel");
    expect(pageSource).toContain("getRecentExternalIngestEvents");
  });
});
