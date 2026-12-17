import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Locale } from "@/lib/i18n/config";
import { deriveOnboardingJourney, type OnboardingFacts } from "@/lib/onboarding";

const language = vi.hoisted(() => ({ value: "pt-BR" as Locale }));
const localState = vi.hoisted(() => ({ tour: { status: "not_started", stopId: null as string | null }, skippedSteps: [] as string[] }));
vi.mock("@/lib/i18n/context", () => ({ useLocale: () => language.value }));
vi.mock("@/components/onboarding/use-onboarding-state", () => ({ useOnboardingState: () => ({ state: localState, dispatch: vi.fn() }) }));

import { OnboardingCard } from "./onboarding-card";

const baseFacts: OnboardingFacts = {
  registered: true,
  profile: "hibrido",
  modeChosen: true,
  hasAccount: true,
  hasTransaction: false,
  hasManualTransaction: false,
  credentialConfigured: false,
  integration: { status: "not_started", connections: 0, linkedAccounts: 0, syncedConnections: 0 },
  hasBudget: false,
  notifications: { decided: false, inAppEnabled: false, pushEnabled: false, pushRegisteredOnAnyDevice: false, telegramEnabled: false, telegramLinked: false },
  hasReadSummary: false,
};

beforeEach(() => {
  language.value = "pt-BR";
});

describe("OnboardingCard", () => {
  it("exibe boas-vindas, prévia 50/30/20 e 3 botões claros quando !hasData", () => {
    const journey = deriveOnboardingJourney(baseFacts);
    const html = renderToStaticMarkup(
      createElement(OnboardingCard, {
        journey,
        profile: "hibrido",
        userId: "user-1",
        hasData: false,
        incomeCents: 600000,
      }),
    );
    expect(html).toContain('data-guided-onboarding="true"');
    expect(html).toContain("Boas-vindas · Primeiros passos");
    expect(html).toContain("3.000,00");
    expect(html).toContain("1.800,00");
    expect(html).toContain("1.200,00");
    expect(html).toContain("Adicionar 1º lançamento");
    expect(html).toContain("Importar extrato");
    expect(html).toContain("Definir orçamento");
    expect(html).toContain("O que você faz aqui");
    expect(html).toContain("Como funciona");
    expect(html).toContain("Por que vale a pena");
    expect(html).toContain("Turbine seu controle automático");
    expect(html).toContain("Instalar app na Tela Inicial");
    expect(html).not.toContain("PC: ícone na barra de endereço");
    expect(html).toContain('/configuracoes?secao=conexoes#open-finance');
    expect(html).toContain('/configuracoes?secao=conexoes#apple-pay');
    expect(html).toContain('/configuracoes?secao=conexoes#telegram');
    expect(html).not.toContain("A visita ao painel ainda não é registrada");
    expect(html).not.toContain("evidência");
  });

  it("localiza o card guiado em inglês", () => {
    language.value = "en";
    const journey = deriveOnboardingJourney(baseFacts);
    const html = renderToStaticMarkup(
      createElement(OnboardingCard, {
        journey,
        profile: "hibrido",
        userId: "user-1",
        hasData: false,
        incomeCents: 600000,
      }),
    );
    expect(html).toContain("Welcome · First steps");
    expect(html).toContain("Add 1st transaction");
    expect(html).toContain("Import statement");
    expect(html).toContain("Set budget");
    expect(html).toContain("What you can do here");
    expect(html).toContain("How it works");
    expect(html).toContain("Why it&#x27;s worth it");
    expect(html).toContain("Supercharge your automatic tracking");
    expect(html).toContain("Install app on Home Screen");
    expect(html).not.toContain("Desktop: icon in address bar");
    expect(html).toContain("Connect Open Finance");
    expect(html).toContain("Apple Pay Shortcut");
    expect(html).toContain("Telegram Chat");
  });

  it("hides a completed or dismissed journey", () => {
    const completedJourney = deriveOnboardingJourney({
      ...baseFacts,
      profile: "manual",
      hasManualTransaction: true,
      hasBudget: true,
      notifications: { ...baseFacts.notifications, decided: true },
      hasReadSummary: true,
    });
    expect(renderToStaticMarkup(createElement(OnboardingCard, {
      journey: completedJourney, profile: "manual", userId: "user-1", hasData: true,
    }))).toBe("");

    localState.tour.status = "dismissed";
    expect(renderToStaticMarkup(createElement(OnboardingCard, {
      journey: deriveOnboardingJourney({ ...baseFacts, profile: "manual" }), profile: "manual", userId: "user-1", hasData: true,
    }))).toBe("");
    localState.tour.status = "not_started";
  });

  it("não aponta para #open-finance no perfil manual e orienta para Conexões", () => {
    const manualJourney = deriveOnboardingJourney({ ...baseFacts, profile: "manual" });
    const html = renderToStaticMarkup(
      createElement(OnboardingCard, {
        journey: manualJourney,
        profile: "manual",
        userId: "user-1",
        hasData: false,
      }),
    );
    expect(html).not.toContain("#open-finance");
    expect(html).toContain('href="/configuracoes?secao=conexoes"');
    expect(html).toContain("Conexões e Open Finance");
  });
});
