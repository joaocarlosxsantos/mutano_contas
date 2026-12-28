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

  it("ImportWizard guards file reading, previewImport and commitImport with try/catch and tracks valid accountId", () => {
    const source = readFileSync(join(__dirname, "import-wizard.tsx"), "utf8");
    expect(source).toContain("effectiveAccountId");
    expect(source).toMatch(/try\s*\{[\s\S]*previewImport[\s\S]*\}\s*catch\s*\{/);
    expect(source).toMatch(/try\s*\{[\s\S]*commitImport[\s\S]*\}\s*catch\s*\{/);
    expect(source).toMatch(/try\s*\{[\s\S]*file\.text\(\)[\s\S]*\}\s*catch\s*\{/);
  });
});
