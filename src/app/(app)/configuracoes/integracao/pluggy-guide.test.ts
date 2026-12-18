import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  PluggyCredentialsGuide,
  PLUGGY_PASSPORT_URL,
  PLUGGY_SECURITY_NOTICE,
} from "./pluggy-guide";

describe("PluggyCredentialsGuide", () => {
  it("links to the official Pluggy Passport access page in separate, safe tabs", () => {
    expect(PLUGGY_PASSPORT_URL).toBe("https://passport.pluggy.ai/acesso-api");
    const html = renderToStaticMarkup(createElement(PluggyCredentialsGuide));
    expect(html).toContain('href="https://passport.pluggy.ai/acesso-api"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it("explains that the secret is shown once and must stay private", () => {
    const html = renderToStaticMarkup(createElement(PluggyCredentialsGuide));
    expect(PLUGGY_SECURITY_NOTICE.toLowerCase()).toContain("aparece na gera");
    expect(PLUGGY_SECURITY_NOTICE.toLowerCase()).toContain("nunca o compartilhe");
    expect(html).not.toContain("Client Secret aparece na geração");
  });

  it("renders the six-step autodidactic guide with video slot, device switcher, preload metadata, and transcript", () => {
    const html = renderToStaticMarkup(createElement(PluggyCredentialsGuide));
    expect(html).toContain("Assistente de configuração Pluggy");
    expect(html).toContain("text-base");
    expect(html).toContain("text-sm");
    expect(html).toContain("<ol");
    expect(html).not.toContain("O que fazer:");
    expect(html).not.toContain("Como fazer:");
    expect(html).not.toContain("Por que isso importa:");
    expect(html).toContain("Client ID e Client Secret");
    expect(html).toContain('aria-valuemax="6"');
    expect(html).toContain("Meus próprios dados via Pluggy Passport");
    expect(html).toContain("/onboarding/v1-caminho-pluggy.mp4?v=3");
    expect(html).not.toContain("/onboarding/02-meu-pluggy.webp");
    expect(html).not.toContain("Imagem ou vídeo demonstrativo ainda não disponível");
    expect(html).toContain("Versão computador");
    expect(html).toContain("Versão celular");
    expect(html).toContain('preload="metadata"');
    expect(html).toContain("<details");
    expect(html).toContain("Ver resumo e transcrição do vídeo");
  });

  it("includes all six desktop and mobile step videos, Pluggy Passport flow, and no legacy URLs or internal notes", () => {
    const source = readFileSync(
      resolve(process.cwd(), "src/app/(app)/configuracoes/integracao/pluggy-guide.tsx"),
      "utf8",
    );
    for (const videoPath of [
      "/onboarding/v1-caminho-pluggy.mp4?v=3",
      "/onboarding/v1-caminho-pluggy-mobile.mp4?v=3",
      "/onboarding/v2-passport-banco.mp4?v=3",
      "/onboarding/v2-passport-banco-mobile.mp4?v=3",
      "/onboarding/v3-passport-chaves.mp4?v=3",
      "/onboarding/v3-passport-chaves-mobile.mp4?v=3",
      "/onboarding/v4-colar-validar.mp4?v=3",
      "/onboarding/v4-colar-validar-mobile.mp4?v=3",
      "/onboarding/v5-conectar-itemid.mp4?v=3",
      "/onboarding/v5-conectar-itemid-mobile.mp4?v=3",
      "/onboarding/v6-sincronizar.mp4?v=3",
      "/onboarding/v6-sincronizar-mobile.mp4?v=3",
    ]) {
      expect(source).toContain(videoPath);
    }
    expect(source).toContain("https://passport.pluggy.ai/acesso-api");
    expect(source).toContain("Abrir Pluggy Passport");
    expect(source).toContain("Client ID");
    expect(source).toContain("Client Secret");
    expect(source).toContain("itemId");
    expect(source).toContain("Vincular itemId");
    expect(source).toContain("Conectar conta");
    expect(source).toContain("Contas vinculadas");
    expect(source).toContain("Salvar vínculo");
    expect(source).toContain("webhook da Pluggy");
    expect(source).not.toContain("Sincronizar agora");
    expect(source).not.toContain("meu.pluggy.ai");
    expect(source).not.toContain("dashboard.pluggy.ai");
    expect(source).not.toContain("responsável pelo produto");
    expect(source).not.toContain("CLIENT_KEYS_UNAUTHORIZED");
    expect(source).not.toContain("Sandbox");
  });
});
