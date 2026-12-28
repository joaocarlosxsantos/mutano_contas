import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/server/actions/goals", () => ({
  contributeToGoal: vi.fn(),
  deleteGoal: vi.fn(),
  updateGoalOrigin: vi.fn(),
  upsertEmergencyGoal: vi.fn(),
}));

vi.mock("@/server/actions/goal-recurring", () => ({
  createGoalRecurringRule: vi.fn(),
  deleteGoalRecurringRule: vi.fn(),
  generateGoalRecurring: vi.fn(),
  toggleGoalRecurringRule: vi.fn(),
}));

vi.mock("@/components/ui/confirm-dialog", () => ({
  useConfirm: () => async () => true,
}));

import { GoalOriginEditor } from "./goal-origin-control";

describe("metas sync and error guards", () => {
  it("GoalOriginEditor resyncs selected account with props and guards updateGoalOrigin", () => {
    const html = renderToStaticMarkup(
      createElement(GoalOriginEditor, {
        goalId: "g1",
        accountId: "acc-2",
        accounts: [
          { id: "acc-1", name: "Corrente", type: "CHECKING", institution: null },
          { id: "acc-2", name: "Reserva CDB", type: "INVESTMENT", institution: null },
        ],
        open: true,
        onClose: () => {},
      }),
    );
    expect(html).toContain('<option value="acc-2" selected="">');

    const source = readFileSync(join(__dirname, "goal-origin-control.tsx"), "utf8");
    expect(source).toContain("if (currentSyncKey !== syncedState)");
    expect(source).toMatch(/try\s*\{[\s\S]*updateGoalOrigin[\s\S]*\}\s*catch\s*\{/);
  });

  it("EmergencyPanel and GoalCard wrap contributeToGoal in transition with disabled state and catch", () => {
    const emergencySource = readFileSync(join(__dirname, "emergency-panel.tsx"), "utf8");
    expect(emergencySource).toContain("if (serverAccountId !== syncedAccountId)");
    expect(emergencySource).toMatch(/try\s*\{[\s\S]*contributeToGoal[\s\S]*\}\s*catch\s*\{/);
    expect(emergencySource).toContain('value="add" disabled={pending}');

    const goalCardSource = readFileSync(join(__dirname, "goal-card.tsx"), "utf8");
    expect(goalCardSource).toMatch(/try\s*\{[\s\S]*contributeToGoal[\s\S]*\}\s*catch\s*\{/);
    expect(goalCardSource).toMatch(/try\s*\{[\s\S]*deleteGoal[\s\S]*\}\s*catch\s*\{/);
    expect(goalCardSource).toContain('value="add" size="sm" disabled={pending}');
  });

  it("GoalRecurringControl and GoalRecurringBanner surface errors and catch rejections", () => {
    const controlSource = readFileSync(join(__dirname, "goal-recurring-control.tsx"), "utf8");
    expect(controlSource).toContain('role="alert"');
    expect(controlSource).toContain("runRuleAction");

    const bannerSource = readFileSync(join(__dirname, "goal-recurring-banner.tsx"), "utf8");
    expect(bannerSource).toMatch(/try\s*\{[\s\S]*generateGoalRecurring[\s\S]*\}\s*catch\s*\{/);
  });
});
