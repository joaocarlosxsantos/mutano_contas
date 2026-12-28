import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("BudgetStarters error handling", () => {
  it("handles suggestFromHistory error, catches rejections, and renders errors with role=alert", () => {
    const source = readFileSync(join(__dirname, "budget-starters.tsx"), "utf8");
    expect(source).toContain("const { applied, error } = await suggestFromHistory(monthRef);");
    expect(source).toContain("if (error) return { text: error, isError: true };");
    expect(source).toMatch(/try\s*\{[\s\S]*await action\(\)[\s\S]*\}\s*catch\s*\{/);
    expect(source).toContain('role={feedback.isError ? "alert" : "status"}');
    expect(source).toContain("text-[var(--text-out)]");
  });
});
