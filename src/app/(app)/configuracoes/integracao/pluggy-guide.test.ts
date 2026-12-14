import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  MEU_PLUGGY_URL,
  PluggyCredentialsGuide,
  PLUGGY_DASHBOARD_URL,
  PLUGGY_SECURITY_NOTICE,
} from "./pluggy-guide";

describe("PluggyCredentialsGuide", () => {
  it("links to the official Dashboard and Meu Pluggy in separate, safe tabs", () => {
    expect(PLUGGY_DASHBOARD_URL).toBe("https://dashboard.pluggy.ai");
    expect(MEU_PLUGGY_URL).toBe("https://meu.pluggy.ai");
    const html = renderToStaticMarkup(createElement(PluggyCredentialsGuide));
    expect(html).toContain('href="https://dashboard.pluggy.ai"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it("explains that the secret is shown once and must stay private", () => {
    const html = renderToStaticMarkup(createElement(PluggyCredentialsGuide));
    expect(PLUGGY_SECURITY_NOTICE.toLowerCase()).toContain("aparece na gera");
    expect(PLUGGY_SECURITY_NOTICE.toLowerCase()).toContain("nunca o compartilhe");
    expect(html).not.toContain("Client Secret aparece na geração");
  });

  it("renders the six-step autodidactic guide with video slot, preload metadata, and transcript", () => {
    const html = renderToStaticMarkup(createElement(PluggyCredentialsGuide));
    expect(html).toContain("Assistente de configuração Pluggy");
    expect(html).toContain("O que fazer:");
    expect(html).toContain("Como fazer:");
    expect(html).toContain("Por que isso importa:");
    expect(html).toContain("Client ID e Client Secret");
    expect(html).toContain('aria-valuemax="6"');
    expect(html).toContain("Meus próprios dados via Meu Pluggy");
    expect(html).toContain("/onboarding/v1-caminho-pluggy.webm");
    expect(html).toContain('preload="metadata"');
    expect(html).toContain("<details");
    expect(html).toContain("Ver resumo e transcrição do vídeo");
  });

  it("includes all six step videos, layperson terms, and no internal placeholder notes", () => {
    const source = readFileSync(
      resolve(process.cwd(), "src/app/(app)/configuracoes/integracao/pluggy-guide.tsx"),
      "utf8",
    );
    for (const videoPath of [
      "/onboarding/v1-caminho-pluggy.webm",
      "/onboarding/v2-meu-pluggy.webm",
      "/onboarding/v3-aplicacao-chaves.webm",
      "/onboarding/v4-colar-validar.webm",
      "/onboarding/v5-widget-conectar.webm",
      "/onboarding/v6-sincronizar.webm",
    ]) {
      expect(source).toContain(videoPath);
    }
    expect(source).toContain("Meu Pluggy");
    expect(source).toContain("janela de autorização do banco");
    expect(source).toContain("Chaves não autorizadas");
    expect(source).toContain("ambiente de teste");
    expect(source).toContain("Vincule as contas");
    expect(source).not.toContain("responsável pelo produto");
    expect(source).not.toContain("CLIENT_KEYS_UNAUTHORIZED");
    expect(source).not.toContain("Sandbox");
  });
});
