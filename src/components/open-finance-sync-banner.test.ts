import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/lib/i18n/context";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

import { hasNewerSyncTimestamp, OpenFinanceSyncBanner } from "./open-finance-sync-banner";

describe("hasNewerSyncTimestamp", () => {
  it("retorna false quando current é nulo, indefinido ou inválido", () => {
    expect(hasNewerSyncTimestamp(null, null)).toBe(false);
    expect(hasNewerSyncTimestamp(undefined, "2026-12-18T10:00:00.000Z")).toBe(false);
    expect(hasNewerSyncTimestamp("not-a-date", "2026-12-18T10:00:00.000Z")).toBe(false);
  });

  it("retorna true quando current é válido e baseline está ausente ou é anterior", () => {
    expect(hasNewerSyncTimestamp("2026-12-18T10:00:00.000Z", null)).toBe(true);
    expect(hasNewerSyncTimestamp("2026-12-18T10:05:00.000Z", "2026-12-18T10:00:00.000Z")).toBe(true);
  });

  it("retorna false quando current é igual ou anterior ao baseline", () => {
    expect(hasNewerSyncTimestamp("2026-12-18T10:00:00.000Z", "2026-12-18T10:00:00.000Z")).toBe(false);
    expect(hasNewerSyncTimestamp("2026-12-18T09:59:00.000Z", "2026-12-18T10:00:00.000Z")).toBe(false);
  });
});

describe("OpenFinanceSyncBanner", () => {
  it("não renderiza no estado inicial sem evento mais novo", () => {
    const html = renderToStaticMarkup(
      createElement(
        I18nProvider as React.ComponentType<{ locale: "pt-BR" | "en"; children?: React.ReactNode }>,
        { locale: "pt-BR" },
        createElement(OpenFinanceSyncBanner, { initialLastSyncedAt: "2026-12-18T10:00:00.000Z" }),
      ),
    );
    expect(html).toBe("");
  });

  it("traduz corretamente o dicionário de componentes em PT-BR e EN", async () => {
    const { getComponentsTranslator } = await import("@/lib/i18n/dictionaries/components");
    const pt = getComponentsTranslator("pt-BR");
    const en = getComponentsTranslator("en");
    expect(pt("Novos registros recebidos do Open Finance.")).toBe("Novos registros recebidos do Open Finance.");
    expect(en("Novos registros recebidos do Open Finance.")).toBe("New records received from Open Finance.");
    expect(pt("Atualizar")).toBe("Atualizar");
    expect(en("Atualizar")).toBe("Refresh");
    expect(pt("Atualizando...")).toBe("Atualizando...");
    expect(en("Atualizando...")).toBe("Refreshing...");
    expect(pt("Dispensar")).toBe("Dispensar");
    expect(en("Dispensar")).toBe("Dismiss");
  });
});
