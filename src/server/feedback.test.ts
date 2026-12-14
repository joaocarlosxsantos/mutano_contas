import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildIssueBody,
  buildIssueTitle,
  resolveFeedbackRepo,
  sanitizePagePath,
  submitFeedback,
} from "./feedback";

describe("feedback server", () => {
  const originalEnv = { ...process.env };
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.GITHUB_FEEDBACK_TOKEN;
    delete process.env.GITHUB_FEEDBACK_REPO;
  });

  afterEach(() => {
    process.env = originalEnv;
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("sanitizes pagePath by stripping query string, hash, and full URLs while keeping friendly labels", () => {
    expect(sanitizePagePath("/configuracoes?secao=dados#feedback")).toBe("/configuracoes");
    expect(sanitizePagePath("tela inicial")).toBe("tela inicial");
    expect(sanitizePagePath("https://evil.test/steal")).toBeUndefined();
    expect(sanitizePagePath("   ")).toBeUndefined();
  });

  it("builds issue title and body without PII or financial data", () => {
    const title = buildIssueTitle({
      type: "bug",
      title: "Erro ao salvar categoria",
      description: "Ao clicar em salvar, o botão fica travado.",
    });
    expect(title).toBe("[Bug] Erro ao salvar categoria");

    const body = buildIssueBody({
      type: "bug",
      title: "Erro ao salvar categoria",
      description: "Ao clicar em salvar, o botão fica travado.",
      pagePath: "/configuracoes?token=secret#frag",
    });
    expect(body).toContain("### Relatório de bug");
    expect(body).toContain("Ao clicar em salvar, o botão fica travado.");
    expect(body).toContain("**Página:** `/configuracoes`");
    expect(body).not.toContain("token=secret");
    expect(body).not.toContain("userId");
  });

  it("rejects invalid GITHUB_FEEDBACK_REPO formats", () => {
    expect(() => resolveFeedbackRepo("owner/repo")).not.toThrow();
    expect(() => resolveFeedbackRepo("invalid-repo")).toThrow("invalid_feedback_repo");
    expect(() => resolveFeedbackRepo("owner/repo/extra")).toThrow("invalid_feedback_repo");
  });

  it("returns pre-filled GitHub URL when GITHUB_FEEDBACK_TOKEN is absent", async () => {
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const result = await submitFeedback({
      type: "enhancement",
      title: "Atalho no teclado",
      description: "Seria ótimo ter atalho para novo lançamento.",
      pagePath: "/lancamentos",
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result.mode).toBe("url");
    expect(result.issueUrl).toContain("https://github.com/joaocarlosxsantos/mutano_contas/issues/new?");
    const url = new URL(result.issueUrl);
    expect(url.searchParams.get("title")).toBe("[Melhoria] Atalho no teclado");
    expect(url.searchParams.get("labels")).toBe("enhancement");
    expect(url.searchParams.get("body")).toContain("/lancamentos");
  });

  it("creates issue via GitHub API when GITHUB_FEEDBACK_TOKEN is configured", async () => {
    process.env.GITHUB_FEEDBACK_TOKEN = "ghp_test_token";
    process.env.GITHUB_FEEDBACK_REPO = "custom-owner/custom-repo";

    const fetchSpy = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          number: 42,
          html_url: "https://github.com/custom-owner/custom-repo/issues/42",
        }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      ),
    );
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const result = await submitFeedback({
      type: "bug",
      title: "Erro no gráfico mensal",
      description: "O gráfico não carrega quando não há lançamentos.",
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.github.com/repos/custom-owner/custom-repo/issues");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer ghp_test_token");
    expect(result).toEqual({
      mode: "created",
      issueNumber: 42,
      issueUrl: "https://github.com/custom-owner/custom-repo/issues/42",
    });
  });

  it("throws controlled error when GitHub API returns error status", async () => {
    process.env.GITHUB_FEEDBACK_TOKEN = "ghp_test_token";
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ message: "Bad credentials" }), { status: 401 }),
    ) as unknown as typeof fetch;

    await expect(
      submitFeedback({
        type: "other",
        title: "Dúvida geral",
        description: "Como funciona a exportação de backup?",
      }),
    ).rejects.toThrow("github_api_error_401");
  });
});
