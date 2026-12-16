import { describe, expect, it } from "vitest";
import { normalizeAccessRoute } from "./access-route";

describe("normalizeAccessRoute", () => {
  it("normaliza raiz e remove query/hash/barra final", () => {
    expect(normalizeAccessRoute("/")).toBe("/");
    expect(normalizeAccessRoute("/painel?mes=2026-04#resumo")).toBe("/painel");
    expect(normalizeAccessRoute("/contas///")).toBe("/contas");
    expect(normalizeAccessRoute("/Lancamentos/")).toBe("/lancamentos");
  });

  it("colapsa segmentos dinâmicos para :id", () => {
    expect(normalizeAccessRoute("/contas/12345")).toBe("/contas/:id");
    expect(normalizeAccessRoute("/transacoes/550e8400-e29b-41d4-a716-446655440000")).toBe(
      "/transacoes/:id",
    );
    expect(normalizeAccessRoute("/grupos/cm1234567890abcdef12/despesas")).toBe(
      "/grupos/:id/despesas",
    );
  });

  it("ignora /dashadmin, /api, /_next e arquivos estáticos", () => {
    expect(normalizeAccessRoute("/dashadmin")).toBeNull();
    expect(normalizeAccessRoute("/dashadmin/login")).toBeNull();
    expect(normalizeAccessRoute("/api/metrics/hit")).toBeNull();
    expect(normalizeAccessRoute("/_next/static/chunks/app.js")).toBeNull();
    expect(normalizeAccessRoute("/icon-192.png")).toBeNull();
    expect(normalizeAccessRoute("/sw.js")).toBeNull();
  });

  it("limita o tamanho máximo da rota a 64 caracteres e rejeita inválidas", () => {
    expect(normalizeAccessRoute("")).toBeNull();
    expect(normalizeAccessRoute("painel")).toBeNull();
    const longPath = "/secao/parte1/parte2/parte3/parte4/parte5/parte6/parte7/parte8/parte9/parte10";
    const normalized = normalizeAccessRoute(longPath);
    expect(normalized).not.toBeNull();
    expect(normalized!.length).toBe(64);
  });
});
