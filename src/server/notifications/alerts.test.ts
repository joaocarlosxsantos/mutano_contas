import { describe, expect, it } from "vitest";
import { buildAlertEvents, type AlertFacts } from "./alerts-build";
import { DEFAULT_NOTIFICATION_PREFERENCES, eventSchema, pushPayload, sanitizeSyncErrorCode, SYNC_ERROR_MAX_LENGTH } from "./policy";

const day = "2026-11-12";
const empty: AlertFacts = { bills: [], cardsDue: [], cardsClosing: [], budgets: [], goals: [], syncProblem: false };
const facts = (patch: Partial<AlertFacts>): AlertFacts => ({ ...empty, ...patch });
const types = (events: ReturnType<typeof buildAlertEvents>) => events.map((event) => event.type);

describe("deterministic notification alerts", () => {
  it("contas: avisa D-3, D-0 e D+1, ignora o resto e usa o deep link de contas a pagar", () => {
    const events = buildAlertEvents("owner", facts({ bills: [
      { id: "b1", name: "Aluguel", totalCents: 150000, dueDate: "2026-11-12", diffDays: 0 },
      { id: "b2", name: "Luz", totalCents: 9500, dueDate: "2026-11-15", diffDays: 3 },
      { id: "b3", name: "Internet", totalCents: 12000, dueDate: "2026-11-11", diffDays: -1 },
      { id: "b4", name: "Fora da janela", totalCents: 100, dueDate: "2026-11-13", diffDays: 1 },
      { id: "b5", name: "Muito atrasada", totalCents: 100, dueDate: "2026-11-09", diffDays: -3 },
    ] }), day);

    expect(types(events)).toEqual(["BILL_OVERDUE_D1", "DUE_BILL_TODAY", "DUE_BILL_D3"]);
    expect(events.every((event) => event.category === "dueBills" && event.actionUrl === "/contas-a-pagar")).toBe(true);
    expect(events[1].body).toContain("Aluguel");
    expect(events[1].body).toContain("R$ 1.500,00");
    expect(events[2].body).toContain("3 dias");
  });

  it("orçamento: 80% alerta, 100% estoura e cada categoria só dispara uma vez por mês", () => {
    const events = buildAlertEvents("owner", facts({ budgets: [
      { id: "budget-a", name: "Lazer", spentCents: 62000, limitCents: 50000 },
      { id: "budget-b", name: "Transporte", spentCents: 42000, limitCents: 50000 },
      { id: "budget-c", name: "Saúde", spentCents: 10000, limitCents: 50000 },
    ] }), day);

    expect(types(events)).toEqual(["BUDGET_EXCEEDED", "BUDGET_WARNING_80"]);
    expect(events[0].body).toContain("Lazer, 124%");
    expect(events[1].body).toContain("Transporte, 84%");
    expect(events[0].dedupeKey).toBe("budget:budget-a:100:2026-11");
    expect(events[1].dedupeKey).toBe("budget:budget-b:80:2026-11");
    expect(buildAlertEvents("owner", facts({ budgets: [] }), day)).toEqual([]);
  });

  it("faturas: fechamento e vencimento com tipos e datas de dedupe distintas", () => {
    const events = buildAlertEvents("owner", facts({
      cardsDue: [
        { id: "card", cardName: "Nubank", invoiceCents: 85000, date: "2026-11-12", diffDays: 0 },
        { id: "card", cardName: "Nubank", invoiceCents: 85000, date: "2026-11-13", diffDays: 1 },
        { id: "card", cardName: "Nubank", invoiceCents: 85000, date: "2026-11-15", diffDays: 3 },
      ],
      cardsClosing: [
        { id: "card", cardName: "Nubank", date: "2026-11-12", diffDays: 0 },
        { id: "card", cardName: "Nubank", date: "2026-11-13", diffDays: 1 },
      ],
    }), day);

    expect(types(events).filter((type) => type === "CARD_INVOICE_DUE")).toHaveLength(3);
    expect(types(events).filter((type) => type === "CARD_INVOICE_CLOSING")).toHaveLength(2);
    expect(events.every((event) => event.actionUrl === "/contas")).toBe(true);
    expect(new Set(events.map((event) => event.dedupeKey)).size).toBe(events.length);
  });

  it("metas: avisa quando atinge o alvo e quando o prazo passou sem concluir", () => {
    const events = buildAlertEvents("owner", facts({ goals: [
      { id: "g1", name: "Reserva", savedCents: 500000, targetCents: 500000, targetDate: "2027-01-01" },
      { id: "g2", name: "Viagem", savedCents: 200000, targetCents: 800000, targetDate: "2026-11-01" },
      { id: "g3", name: "Notebook", savedCents: 100000, targetCents: 400000, targetDate: "2027-06-01" },
    ] }), day);

    expect(types(events)).toEqual(["GOAL_LATE", "GOAL_REACHED"]);
    expect(events[0].body).toContain("Viagem");
    expect(events[0].body).toContain("01/11");
    expect(events[1].body).toContain("Reserva");
    expect(events.every((event) => event.actionUrl === "/metas" && event.category === "goals")).toBe(true);
  });

  it("sync Pluggy é genérico, diário e leva às conexões", () => {
    const events = buildAlertEvents("owner", facts({ syncProblem: true }), day);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ category: "syncAlerts", type: "SYNC_PROBLEM", actionUrl: "/configuracoes/integracao", dedupeKey: `sync:${day}` });
    expect(events[0].metadata).toBeUndefined();
    expect(events[0].body).not.toMatch(/token|senha|conta|agência|banco do/i);
  });

  it("SYNC_PROBLEM grava metadata estruturada com múltiplos bancos e lastErrorCode null sem vazar para body/push", () => {
    const events = buildAlertEvents("owner", facts({
      syncProblem: true,
      syncProblemConnections: [
        {
          connectionId: "conn-1",
          label: "Banco Inter",
          status: "LOGIN_ERROR",
          lastErrorCode: "item:PLUGGY_ITEM_LOGIN_ERROR_USER_AUTHORIZATION_EXPIRED",
          lastAttemptAt: "2026-11-12T10:30:00.000Z",
          lastSyncedAt: "2026-11-11T09:00:00.000Z",
        },
        {
          connectionId: "conn-2",
          label: null,
          status: "OUTDATED",
          lastErrorCode: null,
          lastAttemptAt: null,
          lastSyncedAt: null,
        },
      ],
    }), day);

    expect(events).toHaveLength(1);
    expect(events[0].type).toBe("SYNC_PROBLEM");
    expect(events[0].metadata).toEqual({
      connections: [
        {
          connectionId: "conn-1",
          label: "Banco Inter",
          status: "LOGIN_ERROR",
          lastErrorCode: "item:PLUGGY_ITEM_LOGIN_ERROR_USER_AUTHORIZATION_EXPIRED",
          lastAttemptAt: "2026-11-12T10:30:00.000Z",
          lastSyncedAt: "2026-11-11T09:00:00.000Z",
        },
        {
          connectionId: "conn-2",
          label: null,
          status: "OUTDATED",
          lastErrorCode: null,
          lastAttemptAt: null,
          lastSyncedAt: null,
        },
      ],
    });
    expect(events[0].body).toBe("Sincronização com o banco com problema. Confira Conexões no app.");
    expect(events[0].body).not.toContain("PLUGGY_ITEM_LOGIN_ERROR");
    expect(events[0].body).not.toContain("Banco Inter");
    const push = pushPayload(events[0], DEFAULT_NOTIFICATION_PREFERENCES, "notice-1");
    expect(push.body).not.toContain("PLUGGY_ITEM_LOGIN_ERROR");
    expect(JSON.stringify(push)).not.toContain("conn-1");
  });

  it("sanitiza e trunca lastErrorCode e label em SYNC_PROBLEM sem vazar URLs, tokens ou segredos", () => {
    const huge = `ERR_SYNC_${"A".repeat(300)}`;
    expect(sanitizeSyncErrorCode(huge)).toHaveLength(SYNC_ERROR_MAX_LENGTH);
    expect(sanitizeSyncErrorCode("   \n\t  ")).toBeNull();
    expect(sanitizeSyncErrorCode(null)).toBeNull();

    const hostileError = 'fail https://user:pass@api.pluggy.ai/items?apiKey=secret123 Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTYifQ.sig1234567890 {"client_secret":"topsecret","token":"tok_abc123"}\nAIzaSyD1234567890abcdef';
    const [event] = buildAlertEvents("owner", facts({
      syncProblem: true,
      syncProblemConnections: [
        {
          connectionId: "conn-secret",
          label: "Banco\nhttps://evil.test/steal Bearer abcdefghijklmnopqrst",
          status: "ERROR",
          lastErrorCode: hostileError,
          lastAttemptAt: null,
          lastSyncedAt: null,
        },
      ],
    }), day);

    const conn = event.metadata?.connections[0];
    expect(conn).toBeDefined();
    expect(conn?.lastErrorCode).not.toBeNull();
    expect(conn!.lastErrorCode!.length).toBeLessThanOrEqual(SYNC_ERROR_MAX_LENGTH);
    expect(conn?.lastErrorCode).not.toContain("user:pass");
    expect(conn?.lastErrorCode).not.toContain("api.pluggy.ai");
    expect(conn?.lastErrorCode).not.toContain("secret123");
    expect(conn?.lastErrorCode).not.toContain("eyJhbGciOiJIUzI1NiJ9");
    expect(conn?.lastErrorCode).not.toContain("topsecret");
    expect(conn?.lastErrorCode).not.toContain("tok_abc123");
    expect(conn?.lastErrorCode).not.toContain("AIzaSyD1234567890abcdef");
    expect(conn?.lastErrorCode).not.toContain("\n");
    expect(conn?.label).not.toContain("http");
    expect(conn?.label).not.toContain("steal");
    expect(conn?.label).not.toContain("\n");
  });

  it("redige Authorization Basic, Bearer curto e headers com hífen como x-api-key", () => {
    const basic = sanitizeSyncErrorCode("Authorization: Basic dXNlcjpwYXNz");
    expect(basic).toBe("Authorization: [segredo removido]");
    expect(basic).not.toContain("dXNlcjpwYXNz");

    const shortBearer = sanitizeSyncErrorCode("Authorization: Bearer tok_short_123");
    expect(shortBearer).toBe("Authorization: [segredo removido]");
    expect(shortBearer).not.toContain("tok_short_123");

    const xApiKey = sanitizeSyncErrorCode("x-api-key: my_pluggy_key_999; api-key=pluggy_secret");
    expect(xApiKey).not.toContain("my_pluggy_key_999");
    expect(xApiKey).not.toContain("pluggy_secret");
    expect(xApiKey).toContain("[segredo removido]");

    const hyphenated = sanitizeSyncErrorCode("client-secret=cs_123 access-token=at_456 refresh-token=rt_789 id-token=it_000");
    expect(hyphenated).not.toContain("cs_123");
    expect(hyphenated).not.toContain("at_456");
    expect(hyphenated).not.toContain("rt_789");
    expect(hyphenated).not.toContain("it_000");
  });

  it("evita ReDoS em entrada longa de 100KB executando em poucos milissegundos", () => {
    const payload = "a.".repeat(50_000);
    const start = performance.now();
    const sanitized = sanitizeSyncErrorCode(payload);
    const elapsedMs = performance.now() - start;

    expect(sanitized).not.toBeNull();
    expect(sanitized!.length).toBeLessThanOrEqual(SYNC_ERROR_MAX_LENGTH);
    expect(elapsedMs).toBeLessThan(100);
  });

  it("eventSchema rejeita metadata fora do contrato estrito", () => {
    expect(() => eventSchema.parse({
      userId: "owner",
      category: "syncAlerts",
      type: "SYNC_PROBLEM",
      body: "Sincronização com o banco com problema.",
      dedupeKey: `sync:${day}`,
      metadata: {
        connections: [{
          connectionId: "conn-1",
          label: "Banco",
          status: "ERROR",
          lastErrorCode: "ERR",
          itemIdEnvelope: "should-never-pass",
        }],
      },
    })).toThrow();
  });

  it("nome hostil/ longo é limpo e não vaza link no texto", () => {
    const events = buildAlertEvents("owner", facts({ bills: [
      { id: "b1", name: "Conta\nhttps://evil.test/segredo", totalCents: 1000, dueDate: day, diffDays: 0 },
    ] }), day);
    expect(events[0].body).not.toContain("http");
    expect(events[0].body).not.toContain("\n");
    expect(events[0].body).not.toContain("segredo");
  });

  it("preserva todas as contas no app e mantém as dedupeKeys únicas", () => {
    const many = Array.from({ length: 12 }, (_, index) => ({ id: `b${index}`, name: `Conta ${index}`, totalCents: 1000, dueDate: day, diffDays: 0 }));
    const events = buildAlertEvents("owner", facts({ bills: many }), day);
    expect(events).toHaveLength(12);
    expect(new Set(events.map((event) => event.dedupeKey)).size).toBe(12);
    expect(events.every(e => e.critical)).toBe(true);
  });

  it("push usa o título fixo e o modo discreto esconde valores financeiros", () => {
    const [event] = buildAlertEvents("owner", facts({ bills: [{ id: "b1", name: "Aluguel", totalCents: 150000, dueDate: day, diffDays: 0 }] }), day);
    expect(pushPayload(event, DEFAULT_NOTIFICATION_PREFERENCES, "id").title).toBe("Mutano Contas");
    expect(pushPayload(event, { ...DEFAULT_NOTIFICATION_PREFERENCES, discretePushMode: true }, "id").body).not.toContain("1.500");
  });

  it("orçamento pacing: dispara no dia 10 para VARIABLE com 60%, ignora FIXED, fora da janela, <40% e >=80%", () => {
    const eventsDay10 = buildAlertEvents("owner", facts({ budgets: [
      { id: "b-var", name: "Delivery", spentCents: 30000, limitCents: 50000, nature: "VARIABLE" },
      { id: "b-fix", name: "Aluguel", spentCents: 30000, limitCents: 50000, nature: "FIXED" },
      { id: "b-80", name: "Mercado", spentCents: 40000, limitCents: 50000, nature: "VARIABLE" },
      { id: "b-low", name: "Farmácia", spentCents: 19000, limitCents: 50000, nature: "VARIABLE" },
    ] }), "2026-11-10");

    expect(types(eventsDay10)).toEqual(["BUDGET_WARNING_80", "BUDGET_PACING"]);
    expect(eventsDay10[1]).toMatchObject({
      category: "budget",
      type: "BUDGET_PACING",
      actionUrl: "/orcamento",
      dedupeKey: "budget:b-var:pacing:2026-11",
    });
    expect(eventsDay10[1].body).toContain("Ritmo acelerado em Delivery: 60% do limite no dia 10");

    const day3 = buildAlertEvents("owner", facts({ budgets: [
      { id: "b-var", name: "Delivery", spentCents: 30000, limitCents: 50000, nature: "VARIABLE" },
    ] }), "2026-11-03");
    expect(day3).toEqual([]);

    const day28 = buildAlertEvents("owner", facts({ budgets: [
      { id: "b-var", name: "Delivery", spentCents: 39000, limitCents: 50000, nature: "VARIABLE" },
    ] }), "2026-11-28");
    expect(day28).toEqual([]);
  });
});
