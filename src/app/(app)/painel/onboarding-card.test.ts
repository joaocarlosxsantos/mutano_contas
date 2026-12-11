import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Locale } from "@/lib/i18n/config";
import { deriveOnboardingJourney, type OnboardingFacts } from "@/lib/onboarding";

const language = vi.hoisted(() => ({ value: "pt-BR" as Locale }));
vi.mock("@/lib/i18n/context", () => ({ useLocale: () => language.value }));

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
  });
});
