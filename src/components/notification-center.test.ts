import { describe, expect, it, vi } from "vitest";
import { navigateFromNotification } from "./notification-center";

describe("navigateFromNotification", () => {
  const origin = "https://financeiro.test";

  it("uses router.replace and closes sheet without history.back when sheet consumed history", () => {
    const closeSheet = vi.fn(() => true);
    const router = { push: vi.fn(), replace: vi.fn() };
    const markRead = vi.fn();

    navigateFromNotification({
      item: { id: "notice_1", actionUrl: "/orcamento", readAt: null },
      origin,
      closeSheet,
      router,
      markRead,
    });

    expect(markRead).toHaveBeenCalledWith("notice_1");
    expect(closeSheet).toHaveBeenCalledWith({ navigateBack: false });
    expect(router.replace).toHaveBeenCalledWith("/orcamento");
    expect(router.push).not.toHaveBeenCalled();
  });

  it("uses router.push when sheet did not consume history (e.g. inbox page)", () => {
    const closeSheet = vi.fn(() => false);
    const router = { push: vi.fn(), replace: vi.fn() };
    const markRead = vi.fn();

    navigateFromNotification({
      item: { id: "notice_2", actionUrl: "/orcamento", readAt: null },
      origin,
      closeSheet,
      router,
      markRead,
    });

    expect(markRead).toHaveBeenCalledWith("notice_2");
    expect(closeSheet).toHaveBeenCalledWith({ navigateBack: false });
    expect(router.push).toHaveBeenCalledWith("/orcamento");
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("does not call markRead when notification is already read", () => {
    const closeSheet = vi.fn(() => true);
    const router = { push: vi.fn(), replace: vi.fn() };
    const markRead = vi.fn();

    navigateFromNotification({
      item: { id: "notice_3", actionUrl: "/contas", readAt: "2026-12-21T10:00:00.000Z" },
      origin,
      closeSheet,
      router,
      markRead,
    });

    expect(markRead).not.toHaveBeenCalled();
    expect(router.replace).toHaveBeenCalledWith("/contas");
  });

  it("sanitizes external URLs to /notificacoes", () => {
    const closeSheet = vi.fn(() => true);
    const router = { push: vi.fn(), replace: vi.fn() };

    navigateFromNotification({
      item: { id: "notice_4", actionUrl: "https://evil.test/steal", readAt: null },
      origin,
      closeSheet,
      router,
    });

    expect(router.replace).toHaveBeenCalledWith("/notificacoes");
  });
});
