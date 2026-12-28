import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/server/actions/import", () => ({
  commitImport: vi.fn(),
  deleteImportBatch: vi.fn(),
  previewImport: vi.fn(),
}));

vi.mock("@/components/ui/confirm-dialog", () => ({
  useConfirm: () => async () => true,
}));

import { ImportHistory } from "./import-history";
import { resolveImportAccountState } from "./import-wizard";

describe("importar sync and error guards", () => {
  it("ImportHistory resyncs local items when batches prop updates and releases pendingId in finally", () => {
    const html = renderToStaticMarkup(
      createElement(ImportHistory, {
        batches: [
          {
            id: "b1",
            fileName: "extrato.csv",
            rowCount: 12,
            savedRows: 10,
            createdAt: "2026-12-28T12:00:00.000Z",
            accountName: "Nubank",
          },
        ],
      }),
    );
    expect(html).toContain("extrato.csv");

    const source = readFileSync(join(__dirname, "import-history.tsx"), "utf8");
    expect(source).toContain("if (batches !== syncedBatches)");
    expect(source).toMatch(/try\s*\{[\s\S]*deleteImportBatch[\s\S]*\}\s*catch\s*\{[\s\S]*\}\s*finally\s*\{\s*setPendingId\(null\);\s*\}/);
  });

  it("ImportWizard blocks confirmation instead of silently switching accounts when preview is open", () => {
    const remainingAccounts = [
      { id: "acc-checking", name: "Conta Corrente", type: "CHECKING" },
      { id: "acc-savings", name: "Reserva", type: "SAVINGS" },
    ];

    // Sem prévia aberta: atualiza para a primeira conta disponível
    const withoutPreview = resolveImportAccountState(remainingAccounts, "acc-deleted-card", false);
    expect(withoutPreview.nextAccountId).toBe("acc-checking");
    expect(withoutPreview.accountMissingForPreview).toBe(false);

    // Com prévia aberta: NÃO troca silenciosamente e marca bloqueio da confirmação
    const withPreview = resolveImportAccountState(remainingAccounts, "acc-deleted-card", true);
    expect(withPreview.nextAccountId).toBe("acc-deleted-card");
    expect(withPreview.selectedAccount).toBeNull();
    expect(withPreview.accountMissingForPreview).toBe(true);

    // Quando o usuário escolhe explicitamente outra conta, o bloqueio é liberado
    const afterExplicitPick = resolveImportAccountState(remainingAccounts, "acc-checking", true);
    expect(afterExplicitPick.selectedAccount?.id).toBe("acc-checking");
    expect(afterExplicitPick.accountMissingForPreview).toBe(false);

    const source = readFileSync(join(__dirname, "import-wizard.tsx"), "utf8");
    expect(source).toContain("accountMissingForPreview");
    expect(source).toContain("disabled={pending || selected === 0 || accountMissingForPreview || !selectedAccount}");
    expect(source).toMatch(/try\s*\{[\s\S]*previewImport[\s\S]*\}\s*catch\s*\{/);
    expect(source).toMatch(/try\s*\{[\s\S]*commitImport[\s\S]*\}\s*catch\s*\{/);
    expect(source).toMatch(/try\s*\{[\s\S]*file\.text\(\)[\s\S]*\}\s*catch\s*\{/);
  });
});
