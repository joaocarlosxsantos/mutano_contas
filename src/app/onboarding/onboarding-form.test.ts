import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const actionPending = vi.hoisted(() => ({ main: false, skip: false, call: 0 }));

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useActionState: (action: unknown, initialState: unknown) => {
      const idx = actionPending.call++;
      const isSkip = idx % 2 === 1;
      return [initialState, action, isSkip ? actionPending.skip : actionPending.main] as const;
    },
  };
});

vi.mock("@/lib/i18n/context", () => ({ useLocale: () => "pt-BR" }));
vi.mock("@/server/actions/settings", () => ({ completeOnboarding: vi.fn() }));
vi.mock("@/server/actions/onboarding", () => ({ skipOnboardingCalibration: vi.fn() }));

import { OnboardingForm } from "./onboarding-form";

const defaults = {
  usageProfile: "hibrido" as const,
  income: 500000,
  emergencyMonths: 6,
  savingsTargetPct: 20,
};

beforeEach(() => {
  actionPending.main = false;
  actionPending.skip = false;
  actionPending.call = 0;
});

describe("OnboardingForm", () => {
  it("separa o form de calibração do form de pular mantendo usageProfile oculto", () => {
    const html = renderToStaticMarkup(createElement(OnboardingForm, { defaults }));
    const forms = html.match(/<form\b/g) ?? [];
    expect(forms).toHaveLength(2);
    expect(html).toContain('<input type="hidden" name="usageProfile" value="hibrido"/>');
    expect(html).toContain("Ir para o painel");
    expect(html).toContain("Pular calibração por agora");
  });

  it("não altera o botão Ir para o painel quando apenas Pular calibração está pendente", () => {
    actionPending.skip = true;
    const html = renderToStaticMarkup(createElement(OnboardingForm, { defaults }));
    expect(html).toContain("Abrindo seu painel…");
    expect(html).toContain("Ir para o painel");
    expect(html).not.toContain("Preparando seu painel...");
  });

  it("não altera o botão Pular calibração quando apenas Ir para o painel está pendente", () => {
    actionPending.main = true;
    const html = renderToStaticMarkup(createElement(OnboardingForm, { defaults }));
    expect(html).toContain("Preparando seu painel...");
    expect(html).toContain("Pular calibração por agora");
    expect(html).not.toContain("Abrindo seu painel…");
  });
});
