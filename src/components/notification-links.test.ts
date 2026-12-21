import { describe, expect, it } from "vitest";
import { notificationDestinationLabel, safeNotificationPath } from "./notification-links";

describe("safeNotificationPath", () => {
  it("keeps safe internal paths with query and hash", () => {
    expect(safeNotificationPath("/contas?aba=cartao#fatura", "https://financeiro.test")).toBe("/contas?aba=cartao#fatura");
  });

  it.each(["https://example.com/roubo", "//example.com/roubo", "javascript:alert(1)", "not-a-path"]) (
    "falls back for unsafe destination %s", value => {
      expect(safeNotificationPath(value, "https://financeiro.test")).toBe("/notificacoes");
    },
  );
});

describe("notificationDestinationLabel", () => {
  it.each([
    ["/orcamento", "Ver em Orçamento"],
    ["/painel", "Ver no Painel"],
    ["/contas", "Ver em Contas"],
    ["/contas-a-pagar", "Ver em Contas a pagar"],
    ["/metas", "Ver em Metas"],
    ["/recorrentes", "Ver em Recorrentes"],
    ["/insights", "Ver em Insights"],
    ["/configuracoes/integracao", "Ver em Integrações"],
    ["/notificacoes", "Ver em Notificações"],
    ["/desconhecida", "Ver em Notificações"],
    ["/orcamento?mes=2026-12#topo", "Ver em Orçamento"],
    ["https://evil.test/orcamento", "Ver em Notificações"],
  ])("maps %s to %s", (actionUrl, expected) => {
    expect(notificationDestinationLabel(actionUrl)).toBe(expected);
  });
});
