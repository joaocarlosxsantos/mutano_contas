import { describe, expect, it } from "vitest";
import { normalizeAccessRoute } from "./access-route";

describe("normalizeAccessRoute", () => {
  it("aceita rotas válidas da allowlist e remove query/hash/barra final", () => {
    expect(normalizeAccessRoute("/")).toBe("/");
    expect(normalizeAccessRoute("/painel?mes=2026-04#resumo")).toBe("/painel");
    expect(normalizeAccessRoute("/contas///")).toBe("/contas");
    expect(normalizeAccessRoute("/Lancamentos/")).toBe("/lancamentos");
    expect(normalizeAccessRoute("/configuracoes/integracao")).toBe("/configuracoes/integracao");
  });

  it("normaliza a rota dinâmica real /contas-a-pagar/grupos/[groupId]", () => {
    expect(normalizeAccessRoute("/contas-a-pagar/grupos/12345")).toBe("/contas-a-pagar/grupos/:id");
    expect(
      normalizeAccessRoute("/contas-a-pagar/grupos/550e8400-e29b-41d4-a716-446655440000"),
    ).toBe("/contas-a-pagar/grupos/:id");
    expect(normalizeAccessRoute("/contas-a-pagar/grupos/cm1234567890abcdef12")).toBe(
      "/contas-a-pagar/grupos/:id",
    );
  });

  it("retorna null para rotas inexistentes, bots e scanners fora da allowlist", () => {
    expect(normalizeAccessRoute("/wp-admin")).toBeNull();
    expect(normalizeAccessRoute("/qualquer-coisa-123")).toBeNull();
    expect(normalizeAccessRoute("/.env")).toBeNull();
    expect(normalizeAccessRoute("/contas/12345")).toBeNull();
    expect(normalizeAccessRoute("/contas-a-pagar/grupos/abc/extra")).toBeNull();
  });

  it("ignora /dashadmin, /api, /_next, arquivos estáticos e entradas inválidas", () => {
    expect(normalizeAccessRoute("/dashadmin")).toBeNull();
    expect(normalizeAccessRoute("/dashadmin/login")).toBeNull();
    expect(normalizeAccessRoute("/api/metrics/hit")).toBeNull();
    expect(normalizeAccessRoute("/_next/static/chunks/app.js")).toBeNull();
    expect(normalizeAccessRoute("/icon-192.png")).toBeNull();
    expect(normalizeAccessRoute("/sw.js")).toBeNull();
    expect(normalizeAccessRoute("")).toBeNull();
    expect(normalizeAccessRoute("painel")).toBeNull();
  });
});
