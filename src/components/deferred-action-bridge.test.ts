import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("@/lib/i18n/context", () => ({
  useLocale: () => "pt-BR",
}));

import {
  DeferredActionBridge,
  getInFlightDeleteCount,
  reportDeferredActionCommitted,
  reportDeferredActionError,
  trackInFlightDeletePromise,
} from "./deferred-action-bridge";

describe("DeferredActionBridge", () => {
  it("tracks in-flight delete promises and releases count after resolve or reject", async () => {
    let resolveFirst!: () => void;
    const p1 = trackInFlightDeletePromise(
      new Promise<void>((resolve) => {
        resolveFirst = resolve;
      }),
    );
    expect(getInFlightDeleteCount()).toBe(1);

    resolveFirst();
    await p1;
    expect(getInFlightDeleteCount()).toBe(0);

    const p2 = trackInFlightDeletePromise(Promise.reject(new Error("boom")));
    expect(getInFlightDeleteCount()).toBe(1);
    await expect(p2).rejects.toThrow("boom");
    expect(getInFlightDeleteCount()).toBe(0);
  });

  it("returns false when no bridge is mounted and renders null initially", () => {
    expect(reportDeferredActionCommitted()).toBe(false);
    expect(reportDeferredActionError("Falha")).toBe(false);
    expect(renderToStaticMarkup(createElement(DeferredActionBridge))).toBe("");
  });
});
