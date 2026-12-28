import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/server/actions/recurring", () => ({
  createRecurringRule: vi.fn(),
  generateRecurring: vi.fn(),
}));

import { RuleComposer } from "./rule-composer";

describe("recorrentes sync and error guards", () => {
  it("RuleComposer renders controlled startMonth synced with monthRef prop", () => {
    const html = renderToStaticMarkup(
      createElement(RuleComposer, {
        monthRef: { year: 2027, month: 3 },
        accounts: [{ id: "a1", name: "Conta" }],
        categories: [],
      }),
    );
    expect(html).toContain('name="startMonth"');
    expect(html).toContain('value="2027-03"');

    const source = readFileSync(join(__dirname, "rule-composer.tsx"), "utf8");
    expect(source).toContain("if (monthParam !== syncedMonthParam)");
  });

  it("PendingPanel and RecurringBanner catch generateRecurring rejections and style errors with role=alert", () => {
    const pendingSource = readFileSync(join(__dirname, "pending-panel.tsx"), "utf8");
    expect(pendingSource).toMatch(/try\s*\{[\s\S]*generateRecurring[\s\S]*\}\s*catch\s*\{/);
    expect(pendingSource).toContain('role="alert"');

    const bannerSource = readFileSync(
      join(__dirname, "../../../components/recurring-banner.tsx"),
      "utf8",
    );
    expect(bannerSource).toMatch(/try\s*\{[\s\S]*generateRecurring[\s\S]*\}\s*catch\s*\{/);
    expect(bannerSource).toContain("Não foi possível gerar as recorrências. Tente novamente.");
    expect(bannerSource).not.toContain("Não foi possível carregar. Tente novamente.");
  });

  it("AccountList, NewAccount and NotificationBell guard async errors and visibilitychange", () => {
    const accountListSource = readFileSync(join(__dirname, "../contas/account-list.tsx"), "utf8");
    expect(accountListSource).toMatch(/try\s*\{[\s\S]*saveOpeningBalance[\s\S]*\}\s*catch\s*\{/);

    const newAccountSource = readFileSync(join(__dirname, "../contas/new-account.tsx"), "utf8");
    expect(newAccountSource).toMatch(/try\s*\{[\s\S]*createAccount[\s\S]*\}\s*catch\s*\{/);

    const notificationSource = readFileSync(
      join(__dirname, "../../../components/notification-center.tsx"),
      "utf8",
    );
    expect(notificationSource).toContain('document.visibilityState==="visible"');
  });
});
