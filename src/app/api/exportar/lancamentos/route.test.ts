import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";

const authMock = vi.fn();
const getTransactionsMock = vi.fn();

vi.mock("@/lib/auth", () => ({
  auth: () => authMock(),
}));

vi.mock("@/lib/i18n/server", () => ({
  getLocale: async () => "pt-BR",
}));

vi.mock("@/server/queries", () => ({
  getTransactions: (...args: unknown[]) => getTransactionsMock(...args),
}));

describe("API route /api/exportar/lancamentos", () => {
  beforeEach(() => {
    authMock.mockReset();
    getTransactionsMock.mockReset();
  });

  it("retorna 401 JSON com headers anti-cache quando não autenticado", async () => {
    authMock.mockResolvedValue(null);

    const req = new NextRequest("http://localhost:3000/api/exportar/lancamentos");
    const res = await GET(req);

    expect(res.status).toBe(401);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store, max-age=0");
    expect(res.headers.get("Vary")).toBe("Cookie");
    const body = await res.json();
    expect(body.error).toBe("Não autenticado.");
    expect(getTransactionsMock).not.toHaveBeenCalled();
  });

  it("retorna 200 CSV com headers anti-cache quando autenticado", async () => {
    authMock.mockResolvedValue({ user: { id: "user-123" } });
    getTransactionsMock.mockResolvedValue([]);

    const req = new NextRequest("http://localhost:3000/api/exportar/lancamentos?m=2026-11");
    const res = await GET(req);

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/csv");
    expect(res.headers.get("Cache-Control")).toBe("private, no-store, max-age=0");
    expect(res.headers.get("Vary")).toBe("Cookie");
    expect(getTransactionsMock).toHaveBeenCalledWith("user-123", expect.any(Object), 5000);
  });
});
