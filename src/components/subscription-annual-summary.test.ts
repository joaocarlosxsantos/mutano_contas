import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DetectedSubscription } from "@/lib/subscriptions";

const pathname = vi.hoisted(() => ({ value: "/painel" }));

vi.mock("@/lib/i18n/context", () => ({ useLocale: () => "pt-BR" }));
vi.mock("next/navigation", () => ({
  usePathname: () => pathname.value,
}));

import { SubscriptionAnnualSummary } from "./subscription-annual-summary";

const subscriptions: DetectedSubscription[] = [
  {
    name: "Netflix",
    normalizedName: "netflix",
    currentAmountCents: 4990,
    hasPriceIncrease: false,
    cadence: "monthly",
    monthOccurrences: 4,
    isRegistered: false,
    lastChargedOn: "2026-12-01",
    categoryName: "Entretenimento",
  },
];

beforeEach(() => {
  pathname.value = "/painel";
});

describe("SubscriptionAnnualSummary", () => {
  it("renderiza link com âncora #assinaturas fora de /recorrentes", () => {
    const html = renderToStaticMarkup(createElement(SubscriptionAnnualSummary, { subscriptions }));
    expect(html).toContain('href="/recorrentes#assinaturas"');
    expect(html).toContain("Revisar assinaturas");
    expect(html).not.toContain("<button");
  });

  it("renderiza botão de scroll/foco quando já está em /recorrentes", () => {
    pathname.value = "/recorrentes";
    const html = renderToStaticMarkup(createElement(SubscriptionAnnualSummary, { subscriptions }));
    expect(html).toContain("<button");
    expect(html).toContain('type="button"');
    expect(html).toContain("Revisar assinaturas");
    expect(html).not.toContain('href="/recorrentes#assinaturas"');
  });
});
