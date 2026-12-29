import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getActivityDict } from "@/lib/i18n/dictionaries/activity";
import {
  UNDO_WINDOW_MS,
  canUndoRecategorization,
  collectDeletedTransactionIds,
  createUndoController,
  type PendingDeleteAction,
  type PendingRecategorizeAction,
} from "./undo-controller";
import { UndoToast } from "./undo-toast";

function makeDeleteAction(overrides: Partial<PendingDeleteAction> = {}): PendingDeleteAction {
  return {
    id: "del-1",
    kind: "delete",
    transactionId: "tx-1",
    hiddenIds: ["tx-1"],
    description: "Almoço",
    isPairedTransfer: false,
    isPluggy: false,
    commit: vi.fn(async () => ({ ok: true })),
    onCommitError: vi.fn(),
    onCommitted: vi.fn(),
    fallbackError: "Fallback delete error",
    ...overrides,
  };
}

function makeRecatAction(overrides: Partial<PendingRecategorizeAction> = {}): PendingRecategorizeAction {
  return {
    id: "recat-1",
    kind: "recategorize",
    transactionId: "tx-1",
    description: "Almoço",
    previousCategoryId: "cat-old",
    nextCategoryName: "Alimentação",
    undo: vi.fn(async () => ({ ok: true })),
    onUndoError: vi.fn(),
    onUndone: vi.fn(),
    fallbackError: "Fallback recat error",
    ...overrides,
  };
}

describe("undo-controller", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("defers delete during undo window and cancels cleanly without calling commit when undone", async () => {
    const controller = createUndoController();
    const action = makeDeleteAction();

    controller.scheduleDelete(action);

    expect(controller.getSnapshot().active?.id).toBe("del-1");
    expect(controller.getSnapshot().hiddenIds.has("tx-1")).toBe(true);
    expect(action.commit).not.toHaveBeenCalled();

    const undone = await controller.undoActive();
    expect(undone).toBe(true);
    expect(controller.getSnapshot().active).toBeNull();
    expect(controller.getSnapshot().hiddenIds.has("tx-1")).toBe(false);

    await vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS * 2);
    expect(action.commit).not.toHaveBeenCalled();
    expect(action.onCommitted).not.toHaveBeenCalled();
  });

  it("commits deferred delete exactly once after the undo window expires", async () => {
    const controller = createUndoController();
    const action = makeDeleteAction();

    controller.scheduleDelete(action);
    await vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS - 1);
    expect(action.commit).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(action.commit).toHaveBeenCalledTimes(1);
    expect(action.onCommitted).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot().active).toBeNull();
    expect(controller.getSnapshot().hiddenIds.has("tx-1")).toBe(true);

    // Once server refresh removes tx-1 from the list, syncPresentIds prunes hiddenIds
    controller.syncPresentIds(new Set());
    expect(controller.getSnapshot().hiddenIds.size).toBe(0);
  });

  it("restores hidden transaction and reports error if deferred delete fails on server", async () => {
    const controller = createUndoController();
    const action = makeDeleteAction({
      commit: vi.fn(async () => ({ error: "Não encontrado." })),
    });

    controller.scheduleDelete(action);
    expect(controller.getSnapshot().hiddenIds.has("tx-1")).toBe(true);

    await vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS);
    expect(action.commit).toHaveBeenCalledTimes(1);
    expect(action.onCommitError).toHaveBeenCalledWith("Não encontrado.");
    expect(controller.getSnapshot().hiddenIds.has("tx-1")).toBe(false);
  });

  it("restores hidden transaction with fallback error if deferred delete throws", async () => {
    const controller = createUndoController();
    const action = makeDeleteAction({
      commit: vi.fn(async () => {
        throw new Error("network");
      }),
    });

    controller.scheduleDelete(action);
    await vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS);
    expect(action.onCommitError).toHaveBeenCalledWith("Fallback delete error");
    expect(controller.getSnapshot().hiddenIds.has("tx-1")).toBe(false);
  });

  it("hides and restores both legs of a paired transfer", async () => {
    const ids = collectDeletedTransactionIds(
      [
        { id: "leg-out", transferGroupId: "grp-1" },
        { id: "leg-in", transferGroupId: "grp-1" },
        { id: "other", transferGroupId: null },
      ],
      { id: "leg-out", transferGroupId: "grp-1" },
    );
    expect(ids).toEqual(["leg-out", "leg-in"]);

    const controller = createUndoController();
    const action = makeDeleteAction({
      transactionId: "leg-out",
      hiddenIds: ids,
      isPairedTransfer: true,
    });

    controller.scheduleDelete(action);
    expect(controller.getSnapshot().hiddenIds.has("leg-out")).toBe(true);
    expect(controller.getSnapshot().hiddenIds.has("leg-in")).toBe(true);

    await controller.undoActive();
    expect(controller.getSnapshot().hiddenIds.size).toBe(0);
    expect(action.commit).not.toHaveBeenCalled();
  });

  it("flushes a pending delete exactly once when a second delete or recategorize arrives", async () => {
    const controller = createUndoController();
    const first = makeDeleteAction({ id: "del-1", transactionId: "tx-1", hiddenIds: ["tx-1"] });
    const second = makeDeleteAction({ id: "del-2", transactionId: "tx-2", hiddenIds: ["tx-2"] });

    controller.scheduleDelete(first);
    controller.scheduleDelete(second);

    await Promise.resolve();
    expect(first.commit).toHaveBeenCalledTimes(1);
    expect(second.commit).not.toHaveBeenCalled();
    expect(controller.getSnapshot().active?.id).toBe("del-2");

    // Scheduling a recategorize flushes the second pending delete too
    const recat = makeRecatAction({ id: "recat-1", transactionId: "tx-3" });
    controller.scheduleRecategorize(recat);

    await Promise.resolve();
    expect(second.commit).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot().active?.id).toBe("recat-1");

    await vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS * 2);
    expect(first.commit).toHaveBeenCalledTimes(1);
    expect(second.commit).toHaveBeenCalledTimes(1);
  });

  it("commits pending delete once on dispose (navigation/unmount) and never duplicates", async () => {
    const controller = createUndoController();
    const action = makeDeleteAction();

    controller.scheduleDelete(action);
    controller.dispose();
    controller.dispose();

    await vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS * 2);
    expect(action.commit).toHaveBeenCalledTimes(1);
  });

  it("commits pending delete immediately when dismissed", async () => {
    const controller = createUndoController();
    const action = makeDeleteAction();

    controller.scheduleDelete(action);
    controller.dismissActive();

    await Promise.resolve();
    expect(action.commit).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot().active).toBeNull();
  });

  it("undoes recategorization and guards against duplicate undo clicks", async () => {
    let resolveUndo!: (value: { ok: boolean }) => void;
    const undo = vi.fn(
      () =>
        new Promise<{ ok: boolean }>((resolve) => {
          resolveUndo = resolve;
        }),
    );

    const controller = createUndoController();
    const action = makeRecatAction({ undo });
    controller.scheduleRecategorize(action);

    const firstAttempt = controller.undoActive();
    expect(controller.getSnapshot().undoing).toBe(true);

    // Second click while already undoing is ignored
    const duplicateAttempt = await controller.undoActive();
    expect(duplicateAttempt).toBe(false);
    expect(undo).toHaveBeenCalledTimes(1);

    resolveUndo({ ok: true });
    expect(await firstAttempt).toBe(true);
    expect(controller.getSnapshot().undoing).toBe(false);
    expect(controller.getSnapshot().active).toBeNull();
    expect(action.onUndone).toHaveBeenCalledTimes(1);
  });

  it("reports error when recategorization undo fails", async () => {
    const controller = createUndoController();
    const action = makeRecatAction({
      undo: vi.fn(async () => ({ error: "Categoria não encontrada." })),
    });

    controller.scheduleRecategorize(action);
    const result = await controller.undoActive();
    expect(result).toBe(false);
    expect(action.onUndoError).toHaveBeenCalledWith("Categoria não encontrada.");
    expect(controller.getSnapshot().active).toBeNull();
  });

  it("auto-dismisses recategorize undo toast after window expires", async () => {
    const controller = createUndoController();
    const action = makeRecatAction();

    controller.scheduleRecategorize(action);
    expect(controller.getSnapshot().active?.id).toBe("recat-1");

    await vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS);
    expect(controller.getSnapshot().active).toBeNull();
    expect(action.undo).not.toHaveBeenCalled();
  });

  it("disables recategorization undo only for Pluggy transfers where isTransfer cannot be restored", () => {
    expect(canUndoRecategorization({ origin: "MANUAL", isTransfer: false })).toBe(true);
    expect(canUndoRecategorization({ origin: "PLUGGY", isTransfer: false })).toBe(true);
    expect(canUndoRecategorization({ origin: "CSV", isTransfer: false })).toBe(true);
    expect(canUndoRecategorization({ origin: "PLUGGY", isTransfer: true })).toBe(false);
  });

  it("tracks hasPendingDelete while pending and while in-flight, and still reports commit/error after dispose (Finding #1)", async () => {
    let resolveCommit!: (value: { error?: string; ok?: boolean }) => void;
    const commit = vi.fn(
      () =>
        new Promise<{ error?: string; ok?: boolean }>((resolve) => {
          resolveCommit = resolve;
        }),
    );

    const controller = createUndoController();
    const action = makeDeleteAction({ commit });

    expect(controller.getSnapshot().hasPendingDelete).toBe(false);
    controller.scheduleDelete(action);
    expect(controller.getSnapshot().hasPendingDelete).toBe(true);

    controller.dispose();
    expect(controller.hasPendingDelete()).toBe(true);

    resolveCommit({ ok: true });
    await Promise.resolve();
    await Promise.resolve();
    expect(controller.hasPendingDelete()).toBe(false);
    expect(action.onCommitted).toHaveBeenCalledTimes(1);

    // Also verify error callback is NOT swallowed after dispose
    const errController = createUndoController();
    const errAction = makeDeleteAction({
      commit: vi.fn(async () => ({ error: "Erro no servidor" })),
    });
    errController.scheduleDelete(errAction);
    errController.dispose();
    await Promise.resolve();
    await Promise.resolve();
    expect(errAction.onCommitError).toHaveBeenCalledWith("Erro no servidor");
  });

  it("cancels recategorize undo on row action, batch recategorize, or divergent server refresh (Finding #2)", () => {
    const controller = createUndoController();
    const recat = makeRecatAction({
      transactionId: "tx-1",
      previousCategoryId: "cat-food",
      expectedCategoryId: "cat-health",
      previousIsTransfer: false,
      expectedIsTransfer: false,
    });

    controller.scheduleRecategorize(recat);

    // Pre-refresh state still has previousCategoryId -> keep toast
    controller.syncTransactions([{ id: "tx-1", categoryId: "cat-food", isTransfer: false }]);
    expect(controller.getSnapshot().active?.id).toBe("recat-1");

    // Refresh delivers expected state -> keep toast
    controller.syncTransactions([{ id: "tx-1", categoryId: "cat-health", isTransfer: false }]);
    expect(controller.getSnapshot().active?.id).toBe("recat-1");

    // Divergent state (e.g. marked as transfer or another category) -> cancel toast
    controller.syncTransactions([{ id: "tx-1", categoryId: "cat-health", isTransfer: true }]);
    expect(controller.getSnapshot().active).toBeNull();

    // Row action on another row keeps toast; same row cancels it
    controller.scheduleRecategorize(recat);
    controller.cancelRecategorize("tx-other");
    expect(controller.getSnapshot().active?.id).toBe("recat-1");
    controller.cancelRecategorize("tx-1");
    expect(controller.getSnapshot().active).toBeNull();

    // Batch cancel clears any active recategorize
    controller.scheduleRecategorize(recat);
    controller.cancelRecategorize();
    expect(controller.getSnapshot().active).toBeNull();
  });

  it("does not leak in-flight recategorize undoing state into a new delete toast (Finding #3)", async () => {
    let resolveRecatUndo!: (value: { ok: boolean }) => void;
    const controller = createUndoController();
    const recat = makeRecatAction({
      id: "recat-slow",
      undo: vi.fn(
        () =>
          new Promise<{ ok: boolean }>((resolve) => {
            resolveRecatUndo = resolve;
          }),
      ),
    });

    controller.scheduleRecategorize(recat);
    const recatPromise = controller.undoActive();
    expect(controller.getSnapshot().undoing).toBe(true);

    // New delete arrives while recat undo is still in-flight
    const del = makeDeleteAction({ id: "del-pluggy", transactionId: "tx-pluggy", hiddenIds: ["tx-pluggy"] });
    controller.scheduleDelete(del);

    expect(controller.getSnapshot().active?.id).toBe("del-pluggy");
    expect(controller.getSnapshot().undoing).toBe(false);

    // User can immediately undo the new delete while recat undo is still in-flight
    const delUndone = await controller.undoActive();
    expect(delUndone).toBe(true);
    expect(controller.getSnapshot().active).toBeNull();
    expect(controller.getSnapshot().hiddenIds.has("tx-pluggy")).toBe(false);

    resolveRecatUndo({ ok: true });
    expect(await recatPromise).toBe(true);
    expect(del.commit).not.toHaveBeenCalled();
  });

  it("pauses and resumes active delete and recategorize timers on hover/focus (Finding #6)", async () => {
    const controller = createUndoController({ windowMs: 6000 });
    const del = makeDeleteAction();
    controller.scheduleDelete(del);

    await vi.advanceTimersByTimeAsync(2500);
    controller.pauseActive();

    // Advancing long past the original window while paused must NOT commit
    await vi.advanceTimersByTimeAsync(20000);
    expect(del.commit).not.toHaveBeenCalled();
    expect(controller.getSnapshot().active?.id).toBe("del-1");

    controller.resumeActive();
    await vi.advanceTimersByTimeAsync(3499);
    expect(del.commit).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(del.commit).toHaveBeenCalledTimes(1);

    // Also verify recategorize pause/resume
    const recat = makeRecatAction();
    controller.scheduleRecategorize(recat);
    await vi.advanceTimersByTimeAsync(4000);
    controller.pauseActive();
    await vi.advanceTimersByTimeAsync(15000);
    expect(controller.getSnapshot().active?.id).toBe("recat-1");

    controller.resumeActive();
    await vi.advanceTimersByTimeAsync(1999);
    expect(controller.getSnapshot().active?.id).toBe("recat-1");
    await vi.advanceTimersByTimeAsync(1);
    expect(controller.getSnapshot().active).toBeNull();
  });

  it("preserves in-flight deleted IDs across filter/month switches in syncPresentIds (Finding #8)", async () => {
    let resolveFirst!: (value: { ok: boolean }) => void;
    const first = makeDeleteAction({
      id: "del-1",
      transactionId: "tx-1",
      hiddenIds: ["tx-1"],
      commit: vi.fn(
        () =>
          new Promise<{ ok: boolean }>((resolve) => {
            resolveFirst = resolve;
          }),
      ),
    });
    const second = makeDeleteAction({ id: "del-2", transactionId: "tx-2", hiddenIds: ["tx-2"] });

    const controller = createUndoController();
    controller.scheduleDelete(first);
    controller.scheduleDelete(second); // flushes first (now in-flight)

    // Switch filter/month where tx-1 is absent
    controller.syncPresentIds(new Set(["tx-other"]));
    expect(controller.getSnapshot().hiddenIds.has("tx-1")).toBe(true);
    expect(controller.getSnapshot().hiddenIds.has("tx-2")).toBe(true);

    // Finish first delete; now syncPresentIds can prune tx-1 safely
    resolveFirst({ ok: true });
    await Promise.resolve();
    await Promise.resolve();

    controller.syncPresentIds(new Set(["tx-other"]));
    expect(controller.getSnapshot().hiddenIds.has("tx-1")).toBe(false);
    expect(controller.getSnapshot().hiddenIds.has("tx-2")).toBe(true);
  });
});

describe("UndoToast & i18n", () => {
  it("renders accessible status region with PT-BR and EN labels, line-clamp-2, sticky inline, and 360px-safe layout", () => {
    const pt = getActivityDict("pt-BR");
    const en = getActivityDict("en");

    const htmlPt = renderToStaticMarkup(
      createElement(UndoToast, {
        message: `${pt["Lançamento excluído: "]}"Almoço"`,
        undoLabel: pt["Desfazer"],
        undoingLabel: pt["Desfazendo…"],
        closeLabel: pt["Fechar"],
        undoing: false,
        onUndo: () => {},
        onDismiss: () => {},
      }),
    );
    expect(htmlPt).toContain('role="status"');
    expect(htmlPt).toContain('aria-live="polite"');
    expect(htmlPt).toContain('aria-atomic="true"');
    expect(htmlPt).toContain("Lançamento excluído: &quot;Almoço&quot;");
    expect(htmlPt).toContain(">Desfazer<");
    expect(htmlPt).toContain('aria-label="Fechar"');
    expect(htmlPt).toContain("inset-x-3");
    expect(htmlPt).toContain("min-h-11");
    expect(htmlPt).toContain("line-clamp-2");
    expect(htmlPt).toContain('data-undo-action="true"');

    const htmlEn = renderToStaticMarkup(
      createElement(UndoToast, {
        message: `${en["Categoria alterada para "]}"Food".`,
        undoLabel: en["Desfazer"],
        undoingLabel: en["Desfazendo…"],
        closeLabel: en["Fechar"],
        undoing: true,
        onUndo: () => {},
        onDismiss: () => {},
        variant: "inline",
      }),
    );
    expect(htmlEn).toContain('data-undo-toast="inline"');
    expect(htmlEn).toContain("sticky bottom-0");
    expect(htmlEn).toContain("Category changed to &quot;Food&quot;.");
    expect(htmlEn).toContain(">Undoing…<");
    expect(htmlEn).toContain('aria-label="Close"');
    expect(htmlEn).toContain("disabled");
  });
});
