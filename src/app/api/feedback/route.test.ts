import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireUserId: vi.fn(),
  checkRateLimit: vi.fn(),
  boundedJson: vi.fn(),
  submitFeedback: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  requireUserId: mocks.requireUserId,
}));

vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: mocks.checkRateLimit,
}));

vi.mock("@/server/notifications/http", () => ({
  boundedJson: mocks.boundedJson,
}));

vi.mock("@/server/feedback", async () => {
  const actual = await vi.importActual<typeof import("@/server/feedback")>("@/server/feedback");
  return {
    ...actual,
    submitFeedback: mocks.submitFeedback,
  };
});

import { POST } from "./route";

function makeRequest(headers: Record<string, string> = {}) {
  return new Request("https://app.test/api/feedback", {
    method: "POST",
    headers: {
      origin: "https://app.test",
      "content-type": "application/json",
      ...headers,
    },
    body: "{}",
  });
}

describe("POST /api/feedback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireUserId.mockResolvedValue("user-123");
    mocks.checkRateLimit.mockReturnValue({ allowed: true });
    mocks.boundedJson.mockResolvedValue({
      type: "enhancement",
      title: "Melhorar filtro de datas",
      description: "Adicionar opção de últimos 90 dias no painel.",
      pagePath: "/painel",
    });
    mocks.submitFeedback.mockResolvedValue({
      mode: "url",
      issueUrl: "https://github.com/joaocarlosxsantos/mutano_contas/issues/new?title=test",
    });
  });

  it("returns 401 when user is not authenticated", async () => {
    mocks.requireUserId.mockRejectedValue(new Error("NEXT_REDIRECT"));
    const res = await POST(makeRequest());
    expect(res.status).toBe(401);
    expect((await res.json()).code).toBe("unauthorized");
    expect(mocks.submitFeedback).not.toHaveBeenCalled();
  });

  it.each<Record<string, string>>([
    { origin: "https://evil.test" },
    { origin: "" },
    { "sec-fetch-site": "cross-site" },
  ])("returns 403 for invalid origin headers: %j", async (headers) => {
    const res = await POST(makeRequest(headers));
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("invalid_origin");
    expect(mocks.submitFeedback).not.toHaveBeenCalled();
  });

  it("returns 429 when rate limit is exceeded", async () => {
    mocks.checkRateLimit.mockReturnValue({ allowed: false, retryAfterSeconds: 300 });
    const res = await POST(makeRequest());
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("300");
    expect((await res.json()).code).toBe("rate_limited");
    expect(mocks.checkRateLimit).toHaveBeenCalledWith("feedback:user-123", 5, expect.any(Number), 15 * 60 * 1000);
  });

  it("returns 400 when boundedJson rejects invalid or oversized payload", async () => {
    mocks.boundedJson.mockRejectedValue(new Error("body_too_large"));
    const res = await POST(makeRequest());
    expect(res.status).toBe(400);
  });

  it("returns 400 when Zod validation fails", async () => {
    mocks.boundedJson.mockResolvedValue({
      type: "bug",
      title: "abc",
      description: "curto",
    });
    const res = await POST(makeRequest());
    expect(res.status).toBe(400);
    expect(mocks.submitFeedback).not.toHaveBeenCalled();
  });

  it("returns 200 with prefilled URL when mode is url", async () => {
    const res = await POST(makeRequest());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      mode: "url",
      issueUrl: "https://github.com/joaocarlosxsantos/mutano_contas/issues/new?title=test",
    });
  });

  it("returns 201 when issue is created via GitHub API", async () => {
    mocks.submitFeedback.mockResolvedValue({
      mode: "created",
      issueNumber: 7,
      issueUrl: "https://github.com/joaocarlosxsantos/mutano_contas/issues/7",
    });
    const res = await POST(makeRequest());
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({
      mode: "created",
      issueNumber: 7,
      issueUrl: "https://github.com/joaocarlosxsantos/mutano_contas/issues/7",
    });
  });

  it("returns 502 without leaking details when submitFeedback fails", async () => {
    mocks.submitFeedback.mockRejectedValue(new Error("github_api_error_500"));
    const res = await POST(makeRequest());
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.error).toBeDefined();
    expect(JSON.stringify(body)).not.toContain("github_api_error_500");
  });
});
