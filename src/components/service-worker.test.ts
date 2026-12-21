import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

type ClickEvent = {
  notification: { data: Record<string, unknown>; close: () => void };
  waitUntil: (promise: Promise<unknown>) => void;
};

function clickPush(data: Record<string, unknown>) {
  const listeners = new Map<string, (event: ClickEvent) => void>();
  const navigated: string[] = [];
  const focus = vi.fn();
  const client = {
    url: "https://financeiro.test/painel",
    navigate: vi.fn(async (url: string) => { navigated.push(url); }),
    focus,
  };
  const waitUntil: Promise<unknown>[] = [];
  const self = {
    location: { origin: "https://financeiro.test" },
    clients: { matchAll: async () => [client], openWindow: vi.fn() },
    addEventListener: (name: string, callback: (event: ClickEvent) => void) => listeners.set(name, callback),
  };
  const fetch = vi.fn(async () => { throw new Error("offline"); });
  const source = readFileSync("public/sw.js", "utf8");
  runInNewContext(source, { self, URL, Promise, fetch });
  listeners.get("notificationclick")!({
    notification: { data, close: vi.fn() },
    waitUntil: promise => waitUntil.push(promise),
  });
  return { navigated, fetch, waitUntil, focus };
}

type PushEvent = {
  data?: { json: () => Record<string, unknown> };
  waitUntil: (promise: Promise<unknown>) => void;
};

function receivePush(payload: Record<string, unknown>) {
  const listeners = new Map<string, (event: PushEvent) => void>();
  const showNotification = vi.fn<(title: string, options: { data: Record<string, unknown> }) => Promise<void>>(async () => {});
  const waitUntil: Promise<unknown>[] = [];
  const self = {
    location: { origin: "https://financeiro.test" },
    registration: { showNotification },
    addEventListener: (name: string, callback: (event: PushEvent) => void) => listeners.set(name, callback),
  };
  const source = readFileSync("public/sw.js", "utf8");
  runInNewContext(source, { self, URL, Promise });
  listeners.get("push")!({
    data: { json: () => payload },
    waitUntil: promise => waitUntil.push(promise),
  });
  return { showNotification, waitUntil };
}

describe("service worker notification click", () => {
  it("opens the internal destination when marking read fails", async () => {
    const result = clickPush({ url: "/contas-a-pagar", noticeId: "notice_123" });
    await Promise.all(result.waitUntil);
    expect(result.navigated).toEqual(["https://financeiro.test/contas-a-pagar"]);
    expect(result.fetch).toHaveBeenCalledWith("/api/notifications", expect.objectContaining({
      method: "POST", credentials: "same-origin", keepalive: true,
      body: JSON.stringify({ action: "read", id: "notice_123" }),
    }));
    expect(result.focus).toHaveBeenCalled();
  });

  it("rejects external destinations and still opens the inbox", async () => {
    const result = clickPush({ url: "https://evil.test/" });
    await Promise.all(result.waitUntil);
    expect(result.navigated).toEqual(["https://financeiro.test/notificacoes"]);
    expect(result.fetch).not.toHaveBeenCalled();
  });
});

describe("service worker push", () => {
  it("forwards sanitized url and valid noticeId", async () => {
    const result = receivePush({ body: "Conta vence hoje", url: "/contas-a-pagar", noticeId: "notice_abc-1" });
    await Promise.all(result.waitUntil);
    expect(result.showNotification).toHaveBeenCalledWith(
      "Mutano Contas",
      expect.objectContaining({
        data: {
          url: "https://financeiro.test/contas-a-pagar",
          noticeId: "notice_abc-1",
        },
      }),
    );
  });

  it("sanitizes external url and omits invalid noticeId", async () => {
    const result = receivePush({ body: "Teste", url: "https://evil.test/phish", noticeId: "../bad!" });
    await Promise.all(result.waitUntil);
    const [, options] = result.showNotification.mock.calls[0];
    expect(options.data.url).toBe("https://financeiro.test/notificacoes");
    expect(options.data.noticeId).toBeUndefined();
  });
});
