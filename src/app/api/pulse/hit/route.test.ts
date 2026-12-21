import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

describe("POST /api/pulse/hit", () => {
  const originalIngestUrl = process.env.PULSE_INGEST_URL;
  const originalSiteKey = process.env.PULSE_SITE_KEY;
  const fetchSpy = vi.fn();

  beforeEach(() => {
    fetchSpy.mockReset();
    fetchSpy.mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchSpy);
    process.env.PULSE_INGEST_URL = "https://mutano-pulse.vercel.app/api/v1/ingest/hit";
    process.env.PULSE_SITE_KEY = "pk_pulse_test_123";
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (originalIngestUrl === undefined) delete process.env.PULSE_INGEST_URL;
    else process.env.PULSE_INGEST_URL = originalIngestUrl;
    if (originalSiteKey === undefined) delete process.env.PULSE_SITE_KEY;
    else process.env.PULSE_SITE_KEY = originalSiteKey;
  });

  it("encaminha hit same-origin normalizando query/hash e responde 204", async () => {
    const res = await POST(
      new Request("https://mutanocontas.vercel.app/api/pulse/hit", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          host: "mutanocontas.vercel.app",
          origin: "https://mutanocontas.vercel.app",
          "sec-fetch-site": "same-origin",
          "x-forwarded-for": "203.0.113.10",
        },
        body: JSON.stringify({ path: "/painel/?mes=12#topo" }),
      }),
    );

    expect(res.status).toBe(204);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://mutano-pulse.vercel.app/api/v1/ingest/hit");
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({
      "Content-Type": "application/json",
      Origin: "https://mutanocontas.vercel.app",
    });
    expect(JSON.parse(String(init.body))).toEqual({
      siteKey: "pk_pulse_test_123",
      path: "/painel",
    });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("ignora requisicoes cross-origin e ainda responde 204", async () => {
    const res = await POST(
      new Request("https://mutanocontas.vercel.app/api/pulse/hit", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          host: "mutanocontas.vercel.app",
          origin: "https://evil.example",
          "sec-fetch-site": "cross-site",
        },
        body: JSON.stringify({ path: "/painel" }),
      }),
    );

    expect(res.status).toBe(204);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("descarta corpo maior que 512 bytes sem encaminhar", async () => {
    const res = await POST(
      new Request("https://mutanocontas.vercel.app/api/pulse/hit", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          host: "mutanocontas.vercel.app",
          origin: "https://mutanocontas.vercel.app",
        },
        body: JSON.stringify({ path: `/painel?pad=${"a".repeat(600)}` }),
      }),
    );

    expect(res.status).toBe(204);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("descarta /api, /_next, extensoes estaticas e traversal", async () => {
    for (const badPath of ["/api/health", "/_next/static/chunk.js", "/favicon.ico", "/../etc/passwd", "painel"]) {
      const res = await POST(
        new Request("https://mutanocontas.vercel.app/api/pulse/hit", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            host: "mutanocontas.vercel.app",
            origin: "https://mutanocontas.vercel.app",
          },
          body: JSON.stringify({ path: badPath }),
        }),
      );
      expect(res.status).toBe(204);
    }

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("silencia erros do fetch externo e responde 204", async () => {
    fetchSpy.mockRejectedValue(new Error("network_down"));

    const res = await POST(
      new Request("https://mutanocontas.vercel.app/api/pulse/hit", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          host: "mutanocontas.vercel.app",
          origin: "https://mutanocontas.vercel.app",
        },
        body: JSON.stringify({ path: "/lancamentos" }),
      }),
    );

    expect(res.status).toBe(204);
  });
});
