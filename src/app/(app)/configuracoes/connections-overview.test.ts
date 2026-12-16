import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ConnectionsOverview } from "./connections-overview";
import { connectionStatuses, isOpenFinanceActive } from "./connections-status";
import { PluggyGuideDisclosure } from "./integracao/pluggy-guide-disclosure";

const base = { canIntegrate: true, credentialConfigured: false, connections: [] as { status: string; lastErrorCode: string | null }[], telegramLinked: false };
const healthy = { status: "UPDATED", lastErrorCode: null };
const states = (input: Partial<typeof base>) =>
  Object.fromEntries(connectionStatuses({ ...base, ...input }).map((item) => [item.id, item.state]));

describe("estado das conexões", () => {
  it("Open Finance só fica ativo com credenciais e ao menos uma conexão", () => {
    expect(isOpenFinanceActive(false, [])).toBe(false);
    expect(isOpenFinanceActive(true, [])).toBe(false);
    expect(isOpenFinanceActive(false, [healthy])).toBe(false);
    expect(states({ credentialConfigured: true, connections: [healthy] })["open-finance"]).toBe("active");
  });

  it("conexão em erro não conta como ativa, a não ser que haja outra saudável", () => {
    for (const status of ["ERROR", "LOGIN_ERROR", "OUTDATED", "WAITING_USER_INPUT"]) {
      expect(isOpenFinanceActive(true, [{ status, lastErrorCode: null }])).toBe(false);
    }
    const failed = { status: "UPDATED", lastErrorCode: "AUTO_SYNC_FAILED" };
    expect(isOpenFinanceActive(true, [failed])).toBe(false);
    expect(isOpenFinanceActive(true, [failed, healthy])).toBe(true);
  });

  it("Telegram segue o vínculo; Apple Pay e MCP ficam sem estado", () => {
    expect(states({})).toEqual({ "open-finance": "pending", "apple-pay": null, telegram: "pending", mcp: null });
    expect(states({ telegramLinked: true }).telegram).toBe("active");
  });

  it("omite Open Finance sem a capability de integração", () => {
    expect(states({ canIntegrate: false })).not.toHaveProperty("open-finance");
  });
});

describe("ConnectionsOverview", () => {
  const render = (locale: "pt-BR" | "en") =>
    renderToStaticMarkup(createElement(ConnectionsOverview, { items: connectionStatuses({ ...base, telegramLinked: true }), locale }));

  it("tem uma âncora por conexão e estado em texto", () => {
    const html = render("pt-BR");
    for (const id of ["open-finance", "apple-pay", "telegram", "mcp"]) expect(html).toContain(`href="#${id}"`);
    expect(html.match(/>Ativo</g)).toHaveLength(1);
    expect(html.match(/>Pendente</g)).toHaveLength(1);
    expect(html).toContain("min-h-11");
  });

  it("traduz para inglês", () => {
    const html = render("en");
    expect(html).toContain("Your connections");
    expect(html).toContain("Set up");
    expect(html).not.toContain("Pendente");
  });
});

describe("PluggyGuideDisclosure", () => {
  const render = (defaultOpen: boolean) => renderToStaticMarkup(createElement(PluggyGuideDisclosure, { defaultOpen }));

  it("abre sem conexão e recolhe com conexão", () => {
    expect(render(true)).toContain('<details open=""');
    expect(render(false)).not.toContain('<details open=""');
    expect(render(false)).toContain("<summary");
  });
});
