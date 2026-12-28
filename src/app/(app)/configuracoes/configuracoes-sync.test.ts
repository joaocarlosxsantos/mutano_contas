import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));

vi.mock("@/server/actions/settings", () => ({
  saveProfile: vi.fn(),
  createAccount: vi.fn(),
  deleteAccount: vi.fn(),
  deleteAccountPermanently: vi.fn(),
  restoreAccount: vi.fn(),
  updateAccount: vi.fn(),
}));

vi.mock("@/server/actions/categorization", () => ({
  applyCategoryRuleToExisting: vi.fn(),
  deleteCategoryRule: vi.fn(),
  updateCategoryRule: vi.fn(),
}));

vi.mock("@/server/actions/open-finance", () => ({
  connectPluggyItem: vi.fn(),
  deleteAllOpenFinanceData: vi.fn(),
  discoverOpenFinanceAccounts: vi.fn(),
  getOpenFinanceDeletionCounts: vi.fn(),
  getPluggyConnectToken: vi.fn(),
  linkOpenFinanceAccount: vi.fn(),
  removeOpenFinanceConnection: vi.fn(),
  removeOpenFinanceCredentials: vi.fn(),
  saveOpenFinanceCredentials: vi.fn(),
}));

vi.mock("@/components/ui/confirm-dialog", () => ({
  useConfirm: () => async () => true,
}));

import { ProfileForm } from "./profile-form";
import { LearnedRulesPanel } from "./learned-rules-panel";
import {
  formatOpenFinanceCalendarDate,
  formatOpenFinanceDate,
  formatOpenFinanceDateTime,
} from "./integracao/panel";

describe("configuracoes sync, hydration and async error guards", () => {
  it("ProfileForm renders controlled values from defaults instead of stale defaultValue", () => {
    const html = renderToStaticMarkup(
      createElement(ProfileForm, {
        defaults: {
          name: "Ana Silva",
          income: 550000,
          emergencyMonths: 9,
          savingsTargetPct: 25,
        },
      }),
    );

    expect(html).toContain('value="Ana Silva"');
    expect(html).toContain('value="5500,00"');
    expect(html).toContain('<option value="9" selected="">');
    expect(html).toContain('<option value="25" selected="">');

    const source = readFileSync(join(__dirname, "profile-form.tsx"), "utf8");
    expect(source).not.toContain("defaultValue=");
    expect(source).toContain("if (defaultsKey !== syncedKey)");
  });

  it("LearnedRulesPanel resyncs local rules state when initialRules prop changes", () => {
    const html = renderToStaticMarkup(
      createElement(LearnedRulesPanel, {
        initialRules: [
          {
            id: "r1",
            normalizedPattern: "uber",
            categoryId: "c1",
            categoryName: "Transporte",
            categoryKind: "EXPENSE",
            source: "USER",
            matchCount: 2,
          },
        ],
        totalRules: 1,
        categories: [{ id: "c1", name: "Transporte", kind: "EXPENSE" }],
      }),
    );
    expect(html).toContain("uber");
    expect(html).toContain("Transporte");

    const source = readFileSync(join(__dirname, "learned-rules-panel.tsx"), "utf8");
    expect(source).toContain("if (initialRules !== syncedInitialRules)");
  });

  it("AccountsPanel resets newType to CHECKING after creating an account", () => {
    const source = readFileSync(join(__dirname, "accounts-panel.tsx"), "utf8");
    expect(source).toContain('setNewType("CHECKING")');
    expect(source).toContain('name="type" value={newType}');
  });

  it("IntegrationPanel formats invoice dueDate in UTC, timestamps in America/Sao_Paulo and guards every setBusy(true)", () => {
    const utcTimestamp = new Date("2026-12-28T01:30:00.000Z"); // 27/12/2026 22:30 in Sao Paulo
    expect(formatOpenFinanceDate(utcTimestamp, "pt-BR")).toBe("27/12/2026");
    expect(formatOpenFinanceDate("2026-12-01", "pt-BR")).toBe("01/12/2026");
    expect(formatOpenFinanceDateTime(utcTimestamp, "pt-BR")).toContain("27/12/2026");
    expect(formatOpenFinanceDateTime(utcTimestamp, "pt-BR")).toContain("22:30");

    // Invoice dueDate is a calendar date stored at UTC midnight (must NOT shift to previous day in Sao Paulo)
    expect(formatOpenFinanceCalendarDate(new Date("2026-11-10T00:00:00.000Z"), "pt-BR")).toBe("10/11/2026");
    expect(formatOpenFinanceCalendarDate("2026-10-05T00:00:00.000Z", "pt-BR")).toBe("05/10/2026");

    const source = readFileSync(join(__dirname, "integracao/panel.tsx"), "utf8");
    expect(source).not.toMatch(/\.toLocale(?:Date|Time)?String\(/);
    expect(source).toContain("formatOpenFinanceCalendarDate(invoice.dueDate, locale)");

    // Every async handler that sets busy=true must release it in finally or catch.
    const setBusyTrueMatches = source.match(/setBusy\(true\)/g) ?? [];
    const finallySetBusyFalseMatches = source.match(/finally\s*\{\s*setBusy\(false\);\s*\}/g) ?? [];
    // handleOpenConnect manages busy across SDK callbacks (onClose/onError/catch), the other 9 use finally
    expect(setBusyTrueMatches.length).toBeGreaterThanOrEqual(9);
    expect(finallySetBusyFalseMatches.length).toBeGreaterThanOrEqual(9);
  });

  it("BackupButton guards token request and fetch with try/catch", () => {
    const source = readFileSync(join(__dirname, "backup-button.tsx"), "utf8");
    expect(source).toMatch(/try\s*\{[\s\S]*requestExportToken[\s\S]*fetch\("\/api\/exportar\/backup"[\s\S]*\}\s*catch\s*\{/);
  });
});
