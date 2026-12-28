import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => "/lancamentos",
  useSearchParams: () => new URLSearchParams("q=ifood"),
}));

vi.mock("@/server/actions/edit-transaction", () => ({
  editManualTransaction: vi.fn(),
}));

import { EditTransactionForm } from "./edit-transaction-form";
import { Filters } from "./filters";
import type { PlainTransaction } from "./types";

const SAMPLE_TX: PlainTransaction = {
  id: "tx-1",
  date: "2026-12-20",
  description: "Mercado",
  amountCents: 12345,
  kind: "EXPENSE",
  nature: "VARIABLE",
  categoryId: null,
  categoryName: null,
  categoryColor: null,
  accountId: "acc-1",
  accountName: "Conta corrente",
  isCard: false,
  notes: null,
  isTransfer: false,
  origin: "MANUAL",
  transferGroupId: null,
  recurringRuleId: null,
  installmentGroupId: null,
  installmentNumber: null,
  installmentTotal: null,
};

describe("lancamentos sync and error guards", () => {
  it("Filters synchronizes search input q with URL searchParams and clears on Limpar", () => {
    const html = renderToStaticMarkup(
      createElement(Filters, { categories: [], accounts: [] }),
    );
    expect(html).toContain('value="ifood"');

    const source = readFileSync(join(__dirname, "filters.tsx"), "utf8");
    expect(source).toContain("if (paramQ !== syncedQ)");
    expect(source).toContain('setQ("")');
  });

  it("PeriodSwitcher synchronizes from/to inputs when range prop changes", () => {
    const source = readFileSync(join(__dirname, "period-switcher.tsx"), "utf8");
    expect(source).toContain("if (rangeKey !== syncedRangeKey)");
  });

  it("EditTransactionForm uses controlled values synced with transaction and catches action failures", () => {
    const html = renderToStaticMarkup(
      createElement(EditTransactionForm, { transaction: SAMPLE_TX, onSaved: () => {} }),
    );
    expect(html).toContain('value="Mercado"');
    expect(html).toContain('value="123,45"');
    expect(html).toContain('value="2026-12-20"');

    const source = readFileSync(join(__dirname, "edit-transaction-form.tsx"), "utf8");
    expect(source).not.toContain("defaultValue=");
    expect(source).toContain("if (txKey !== syncedKey)");
    expect(source).toMatch(/try\s*\{[\s\S]*editManualTransaction[\s\S]*\}\s*catch\s*\{/);
  });

  it("TransferDialog and SplitDialog refresh the route after saving and guard rejections", () => {
    const transferSource = readFileSync(join(__dirname, "transfer-dialog.tsx"), "utf8");
    expect(transferSource).toContain("router.refresh()");
    expect(transferSource).toMatch(/try\s*\{[\s\S]*createTransfer[\s\S]*\}\s*catch\s*\{/);

    const splitSource = readFileSync(join(__dirname, "split-dialog.tsx"), "utf8");
    expect((splitSource.match(/router\.refresh\(\)/g) ?? []).length).toBeGreaterThanOrEqual(2);
  });
});
