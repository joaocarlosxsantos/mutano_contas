import { describe, expect, it, vi } from "vitest";
vi.mock("./site-chat.module.css", () => ({ default: { anchor: "anchor", panel: "panel", typingDots: "typing-dots", typingDot: "typing-dot" } }));
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ChatCommandMenu, ChatPending, ChatTranscript, SITE_CHAT_GREETING } from "./site-chat";
import { SITE_CHAT_COMMANDS, floatingChatBottom, isSiteChatCommand } from "@/lib/site-chat";
import { BOT_COMMANDS } from "@/server/telegram/commands";

describe("Chat acessível e menu compartilhado", () => {
  it("mantém uma saudação própria sem afirmar equivalência com o Telegram", () => {
    expect(SITE_CHAT_GREETING.text).toBe("Oi! 👋 Vamos olhar suas contas? Escolha um comando ou escreva sua pergunta.");
    expect(SITE_CHAT_GREETING.text).not.toMatch(/respostas?.{0,40}telegram|telegram.{0,40}respostas?/i);
  });
  it("expõe todos os comandos publicados pelo bot e somente comandos exatos", () => {
    for (const item of BOT_COMMANDS) expect(SITE_CHAT_COMMANDS.some(c => c.command === `/${item.command}`)).toBe(true);
    expect(isSiteChatCommand("/resumo semana")).toBe(true); expect(isSiteChatCommand("/saldo other-owner")).toBe(false);
    const html = renderToStaticMarkup(createElement(ChatCommandMenu, { busy: true, onSelect: () => {} }));
    expect(html).toContain("Pausar avisos"); expect(html).toContain("disabled"); expect(html).toContain("min-h-11");
  });
  it("mantém texto financeiro literal, linhas e anúncio acessível sem executar HTML", () => {
    const html = renderToStaticMarkup(createElement(ChatTranscript, { busy: false, messages: [{ id: 1, role: "assistant", text: '<script>alert(1)</script>\nR$ 10,00' }] }));
    expect(html).not.toContain("<script>"); expect(html).toContain("&lt;script&gt;"); expect(html).toContain("whitespace-pre-wrap"); expect(html).toContain('role="log"');
  });
  it("mostra o indicador 'digitando' só durante a espera e o anuncia ao leitor de tela", () => {
    const loading = renderToStaticMarkup(createElement(ChatPending, { busy: true }));
    expect(loading).toContain('role="status"'); expect(loading).toContain('aria-live="polite"');
    expect(loading).toContain("Assistente digitando"); expect(loading).toContain("digitando");
    expect(loading.match(/typing-dot"/g)?.length).toBe(3);
    expect(renderToStaticMarkup(createElement(ChatPending, { busy: false }))).toBe("");
  });
  it("separa o ícone da navegação mobile e do banner de instalação, inclusive em paisagem", () => {
    expect(floatingChatBottom(800, { left: 16, right: 64 }, [{ left: 0, right: 390, top: 720, height: 80 }])).toBe(96);
    expect(floatingChatBottom(800, { left: 16, right: 64 }, [{ left: 16, right: 374, top: 550, height: 150 }])).toBe(266);
    expect(floatingChatBottom(900, { left: 248, right: 296 }, [{ left: 900, right: 1280, top: 700, height: 180 }])).toBe(24);
    expect(floatingChatBottom(390, { left: 16, right: 64 }, [{ left: 0, right: 800, top: 318, height: 72 }])).toBe(88);
    expect(floatingChatBottom(844, { left: 326, right: 374 }, [{ left: 0, right: 390, top: 756, height: 88 }])).toBe(104);
    expect(floatingChatBottom(720, { left: 1208, right: 1256 }, [{ left: 900, right: 1280, top: 700, height: 20 }])).toBe(36);
    // Floating undo toast on 360x640 and 390x844 lifts the chat launcher above the toast
    expect(floatingChatBottom(640, { left: 296, right: 344 }, [{ left: 12, right: 348, top: 488, height: 64 }])).toBe(168);
    expect(floatingChatBottom(844, { left: 326, right: 374 }, [{ left: 12, right: 378, top: 692, height: 64 }])).toBe(168);
  });
  it("observa o toast flutuante de desfazer como obstaculo para evitar sobreposicao no mobile", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const source = readFileSync(resolve(process.cwd(), "src/components/site-chat.tsx"), "utf8");
    expect(source).toContain('[data-undo-toast="floating"]');
  });
});
