import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/lib/i18n/context", () => ({
  useLocale: () => "pt-BR",
}));

vi.mock("@/server/actions/goals", () => ({
  createGoal: vi.fn(),
  contributeToGoal: vi.fn(),
  deleteGoal: vi.fn(),
  updateGoalOrigin: vi.fn(),
  upsertEmergencyGoal: vi.fn(),
}));

vi.mock("@/server/actions/goal-recurring", () => ({
  createGoalRecurringRule: vi.fn(),
  toggleGoalRecurringRule: vi.fn(),
  deleteGoalRecurringRule: vi.fn(),
}));

vi.mock("@/components/ui/confirm-dialog", () => ({
  useConfirm: () => async () => false,
}));

vi.mock("@/components/ui/money", () => ({
  Money: ({ cents }: { cents: number }) => createElement("span", null, String(cents)),
}));

import { GoalComposer } from "./goal-composer";
import { GoalCard } from "./goal-card";
import { EmergencyPanel } from "./emergency-panel";
import { GoalRecurringControl } from "./goal-recurring-control";

const accounts = [
  { id: "acc-1", name: "Nubank", type: "CHECKING", institution: "Nu", },
  { id: "acc-2", name: "Tesouro", type: "INVESTMENT", institution: "B3" },
];

describe("goal origin UI", () => {
  it("GoalComposer renderiza origem externa e contas disponíveis", () => {
    const html = renderToStaticMarkup(createElement(GoalComposer, { accounts }));
    expect(html).toContain("Origem do valor");
    expect(html).toContain("Origem externa (fora das contas)");
    expect(html).toContain("Nubank (Conta corrente)");
    expect(html).toContain("Tesouro (Investimento)");
  });

  it("GoalCard exibe badge da conta vinculada ou origem externa e botão Alterar origem", () => {
    const linkedHtml = renderToStaticMarkup(
      createElement(GoalCard, {
        goal: {
          id: "g-1",
          name: "Carro",
          kind: "PURCHASE",
          targetCents: 500000,
          savedCents: 100000,
          targetDate: null,
          color: "#2349C9",
          note: null,
          accountId: "acc-2",
        },
        monthsAtCurrentPace: 5,
        accounts,
      }),
    );
    expect(linkedHtml).toContain("Origem: Tesouro");
    expect(linkedHtml).toContain("Alterar origem");

    const externalHtml = renderToStaticMarkup(
      createElement(GoalCard, {
        goal: {
          id: "g-2",
          name: "Viagem",
          kind: "TRIP",
          targetCents: 300000,
          savedCents: 50000,
          targetDate: null,
          color: "#2349C9",
          note: null,
          accountId: null,
        },
        monthsAtCurrentPace: 4,
        accounts,
      }),
    );
    expect(externalHtml).toContain("Origem: Origem externa");
    expect(externalHtml).toContain("Alterar origem");
  });

  it("EmergencyPanel renderiza seletor antes da criação e badge/botão após criada", () => {
    const beforeHtml = renderToStaticMarkup(
      createElement(EmergencyPanel, {
        target: 600000,
        saved: 0,
        months: 6,
        costBase: 100000,
        usingRealCost: true,
        goalId: null,
        accountId: null,
        accounts,
        monthlyCapacity: 50000,
      }),
    );
    expect(beforeHtml).toContain("Origem do valor");
    expect(beforeHtml).toContain("Origem externa (fora das contas)");
    expect(beforeHtml).toContain("Nubank (Conta corrente)");
    expect(beforeHtml).toContain("Criar minha reserva de emergência");

    const afterHtml = renderToStaticMarkup(
      createElement(EmergencyPanel, {
        target: 600000,
        saved: 200000,
        months: 6,
        costBase: 100000,
        usingRealCost: true,
        goalId: "emg-1",
        accountId: "acc-1",
        accounts,
        monthlyCapacity: 50000,
      }),
    );
    expect(afterHtml).toContain("Origem: Nubank");
    expect(afterHtml).toContain("Alterar origem");
  });

  it("GoalRecurringControl exibe aviso Open Finance quando linkedAccountMode é integracao", () => {
    const html = renderToStaticMarkup(
      createElement(GoalRecurringControl, {
        goalId: "g-of",
        rule: null,
        linkedAccountMode: "integracao",
      }),
    );
    expect(html).toContain("Saldo sincronizado via Open Finance — aporte recorrente manual indisponível.");
    expect(html).not.toContain("Configurar aporte automático");
  });

  it("EmergencyPanel exibe seletor de transferência quando conta vinculada é manual e há outra conta manual", () => {
    const manualAccounts = [
      { id: "acc-1", name: "Nubank", type: "CHECKING", institution: "Nu", financeMode: "manual" },
      { id: "acc-2", name: "Tesouro", type: "INVESTMENT", institution: "B3", financeMode: "manual" },
      { id: "acc-3", name: "Itaú OF", type: "CHECKING", institution: "Itaú", financeMode: "integracao" },
    ];
    const html = renderToStaticMarkup(
      createElement(EmergencyPanel, {
        target: 600000,
        saved: 200000,
        months: 6,
        costBase: 100000,
        usingRealCost: true,
        goalId: "emg-1",
        accountId: "acc-2",
        accounts: manualAccounts,
        monthlyCapacity: 50000,
      }),
    );
    expect(html).toContain("Transferir da conta (opcional)");
    expect(html).toContain("Nubank (Conta corrente)");
    expect(html).not.toContain("Itaú OF");
  });
});
