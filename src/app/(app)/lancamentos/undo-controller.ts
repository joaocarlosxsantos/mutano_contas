import type { PlainTransaction } from "./types";

export const UNDO_WINDOW_MS = 6000;

export type ActionResult = { error?: string; ok?: boolean } | void;

export type PendingDeleteAction = {
  id: string;
  kind: "delete";
  transactionId: string;
  hiddenIds: string[];
  description: string;
  isPairedTransfer: boolean;
  isPluggy: boolean;
  commit: () => Promise<ActionResult>;
  onCommitError: (message: string) => void;
  onCommitted: () => void;
  fallbackError: string;
};

export type PendingRecategorizeAction = {
  id: string;
  kind: "recategorize";
  transactionId: string;
  description: string;
  previousCategoryId: string | null;
  expectedCategoryId?: string | null;
  previousIsTransfer?: boolean;
  expectedIsTransfer?: boolean;
  previousNature?: "FIXED" | "VARIABLE";
  nextCategoryName: string | null;
  undo: () => Promise<ActionResult>;
  onUndoError: (message: string) => void;
  onUndone: () => void;
  fallbackError: string;
};

export type PendingUndoAction = PendingDeleteAction | PendingRecategorizeAction;

export type UndoSnapshot = {
  active: PendingUndoAction | null;
  hiddenIds: ReadonlySet<string>;
  undoing: boolean;
  hasPendingDelete: boolean;
};

/**
 * Returns every transaction ID in the current list that belongs to the deletion target
 * (including both legs of a paired transfer when both are rendered).
 */
export function collectDeletedTransactionIds(
  transactions: Pick<PlainTransaction, "id" | "transferGroupId">[],
  target: Pick<PlainTransaction, "id" | "transferGroupId">,
): string[] {
  if (!target.transferGroupId) return [target.id];
  const ids = transactions
    .filter((t) => t.id === target.id || t.transferGroupId === target.transferGroupId)
    .map((t) => t.id);
  return ids.length > 0 ? ids : [target.id];
}

/**
 * Pluggy transfers have `isTransfer` flipped to `false` by `setTransactionCategory`
 * when assigned a category, and no existing server action can restore `isTransfer: true`
 * on a Pluggy transaction. Skip undo in that case rather than offering an unfaithful undo.
 */
export function canUndoRecategorization(
  tx: Pick<PlainTransaction, "origin" | "isTransfer">,
): boolean {
  return !(tx.origin === "PLUGGY" && tx.isTransfer);
}

type InternalDeleteEntry = {
  action: PendingDeleteAction;
  settled: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  remainingMs: number;
  startedAt: number;
  paused: boolean;
};

type InternalRecategorizeEntry = {
  action: PendingRecategorizeAction;
  timer: ReturnType<typeof setTimeout> | null;
  remainingMs: number;
  startedAt: number;
  paused: boolean;
  observedExpected: boolean;
};

export function createUndoController(options?: {
  windowMs?: number;
  onChange?: (snapshot: UndoSnapshot) => void;
}) {
  const windowMs = options?.windowMs ?? UNDO_WINDOW_MS;
  const onChange = options?.onChange;

  let activeDelete: InternalDeleteEntry | null = null;
  let activeRecategorize: InternalRecategorizeEntry | null = null;
  const hiddenIds = new Set<string>();
  const inFlightDeletes = new Set<InternalDeleteEntry>();
  const undoingIds = new Set<string>();
  let disposed = false;

  function hasPendingDelete(): boolean {
    return activeDelete !== null || inFlightDeletes.size > 0;
  }

  function getSnapshot(): UndoSnapshot {
    const active = activeDelete?.action ?? activeRecategorize?.action ?? null;
    return {
      active,
      hiddenIds: new Set(hiddenIds),
      undoing: active !== null && undoingIds.has(active.id),
      hasPendingDelete: hasPendingDelete(),
    };
  }

  function emit() {
    if (disposed) return;
    onChange?.(getSnapshot());
  }

  function clearTimer(timer: ReturnType<typeof setTimeout> | null) {
    if (timer !== null) clearTimeout(timer);
  }

  async function commitDelete(entry: InternalDeleteEntry) {
    if (entry.settled) return;
    entry.settled = true;
    entry.paused = false;
    clearTimer(entry.timer);
    entry.timer = null;

    inFlightDeletes.add(entry);
    if (activeDelete === entry) {
      activeDelete = null;
    }
    emit();

    try {
      const result = await entry.action.commit();
      inFlightDeletes.delete(entry);
      if (result && result.error) {
        for (const id of entry.action.hiddenIds) hiddenIds.delete(id);
        emit();
        entry.action.onCommitError(result.error);
        return;
      }
      emit();
      entry.action.onCommitted();
    } catch {
      inFlightDeletes.delete(entry);
      for (const id of entry.action.hiddenIds) hiddenIds.delete(id);
      emit();
      entry.action.onCommitError(entry.action.fallbackError);
    }
  }

  function flushActiveDelete() {
    if (!activeDelete) return;
    const entry = activeDelete;
    void commitDelete(entry);
  }

  function clearActiveRecategorize() {
    if (!activeRecategorize) return;
    clearTimer(activeRecategorize.timer);
    activeRecategorize.timer = null;
    activeRecategorize = null;
  }

  function armDeleteTimer(entry: InternalDeleteEntry) {
    clearTimer(entry.timer);
    entry.paused = false;
    entry.startedAt = Date.now();
    entry.timer = setTimeout(() => {
      void commitDelete(entry);
    }, entry.remainingMs);
  }

  function armRecategorizeTimer(entry: InternalRecategorizeEntry) {
    clearTimer(entry.timer);
    entry.paused = false;
    entry.startedAt = Date.now();
    entry.timer = setTimeout(() => {
      if (activeRecategorize === entry) {
        activeRecategorize = null;
        emit();
      }
    }, entry.remainingMs);
  }

  function scheduleDelete(action: PendingDeleteAction) {
    if (disposed) return;
    flushActiveDelete();
    clearActiveRecategorize();

    for (const id of action.hiddenIds) hiddenIds.add(id);

    const entry: InternalDeleteEntry = {
      action,
      settled: false,
      timer: null,
      remainingMs: windowMs,
      startedAt: Date.now(),
      paused: false,
    };
    activeDelete = entry;
    armDeleteTimer(entry);

    emit();
  }

  function scheduleRecategorize(action: PendingRecategorizeAction) {
    if (disposed) return;
    flushActiveDelete();
    clearActiveRecategorize();

    const entry: InternalRecategorizeEntry = {
      action,
      timer: null,
      remainingMs: windowMs,
      startedAt: Date.now(),
      paused: false,
      observedExpected: false,
    };
    activeRecategorize = entry;
    armRecategorizeTimer(entry);

    emit();
  }

  async function undoActive(): Promise<boolean> {
    if (disposed) return false;

    if (activeDelete) {
      const entry = activeDelete;
      if (entry.settled) return false;
      entry.settled = true;
      entry.paused = false;
      clearTimer(entry.timer);
      entry.timer = null;
      activeDelete = null;
      for (const id of entry.action.hiddenIds) hiddenIds.delete(id);
      emit();
      return true;
    }

    if (activeRecategorize) {
      const entry = activeRecategorize;
      if (undoingIds.has(entry.action.id)) return false;
      entry.paused = false;
      clearTimer(entry.timer);
      entry.timer = null;
      undoingIds.add(entry.action.id);
      emit();

      try {
        const result = await entry.action.undo();
        undoingIds.delete(entry.action.id);
        if (activeRecategorize === entry) activeRecategorize = null;
        emit();

        if (result && result.error) {
          entry.action.onUndoError(result.error);
          return false;
        }
        entry.action.onUndone();
        return true;
      } catch {
        undoingIds.delete(entry.action.id);
        if (activeRecategorize === entry) activeRecategorize = null;
        emit();
        entry.action.onUndoError(entry.action.fallbackError);
        return false;
      }
    }

    return false;
  }

  function dismissActive() {
    if (disposed) return;
    const active = activeDelete?.action ?? activeRecategorize?.action ?? null;
    if (!active || undoingIds.has(active.id)) return;
    if (activeDelete) {
      flushActiveDelete();
      return;
    }
    if (activeRecategorize) {
      clearActiveRecategorize();
      emit();
    }
  }

  function pauseActive() {
    if (disposed) return;
    if (activeDelete && !activeDelete.settled && !activeDelete.paused && activeDelete.timer !== null) {
      const elapsed = Math.max(0, Date.now() - activeDelete.startedAt);
      activeDelete.remainingMs = Math.max(0, activeDelete.remainingMs - elapsed);
      clearTimer(activeDelete.timer);
      activeDelete.timer = null;
      activeDelete.paused = true;
      return;
    }
    if (
      activeRecategorize &&
      !activeRecategorize.paused &&
      !undoingIds.has(activeRecategorize.action.id) &&
      activeRecategorize.timer !== null
    ) {
      const elapsed = Math.max(0, Date.now() - activeRecategorize.startedAt);
      activeRecategorize.remainingMs = Math.max(0, activeRecategorize.remainingMs - elapsed);
      clearTimer(activeRecategorize.timer);
      activeRecategorize.timer = null;
      activeRecategorize.paused = true;
    }
  }

  function resumeActive() {
    if (disposed) return;
    if (activeDelete && !activeDelete.settled && activeDelete.paused) {
      armDeleteTimer(activeDelete);
      return;
    }
    if (
      activeRecategorize &&
      activeRecategorize.paused &&
      !undoingIds.has(activeRecategorize.action.id)
    ) {
      armRecategorizeTimer(activeRecategorize);
    }
  }

  function cancelRecategorize(transactionId?: string) {
    if (disposed || !activeRecategorize) return;
    if (transactionId && activeRecategorize.action.transactionId !== transactionId) return;
    if (undoingIds.has(activeRecategorize.action.id)) return;
    clearActiveRecategorize();
    emit();
  }

  /**
   * Prunes IDs that have already disappeared from the server-rendered transaction list
   * after a committed delete so `hiddenIds` never grows unbounded, while keeping
   * active and in-flight delete IDs protected across filter/month changes.
   */
  function syncPresentIds(presentIds: ReadonlySet<string>) {
    let changed = false;
    const protectedIds = new Set<string>(activeDelete?.action.hiddenIds ?? []);
    for (const entry of inFlightDeletes) {
      for (const id of entry.action.hiddenIds) protectedIds.add(id);
    }
    for (const id of Array.from(hiddenIds)) {
      if (!presentIds.has(id) && !protectedIds.has(id)) {
        hiddenIds.delete(id);
        changed = true;
      }
    }
    if (changed) emit();
  }

  /**
   * Keeps hidden IDs in sync and cancels an active recategorize undo toast
   * if the rendered transaction diverges from the expected post-recategorize state.
   */
  function syncTransactions(
    rows: ReadonlyArray<Pick<PlainTransaction, "id" | "categoryId" | "isTransfer">>,
  ) {
    const presentIds = new Set<string>();
    for (const row of rows) presentIds.add(row.id);
    syncPresentIds(presentIds);

    if (!activeRecategorize || undoingIds.has(activeRecategorize.action.id)) return;
    const entry = activeRecategorize;
    const hasExpectedCategory =
      Object.prototype.hasOwnProperty.call(entry.action, "expectedCategoryId") &&
      entry.action.expectedCategoryId !== undefined;
    if (!hasExpectedCategory) return;

    const current = rows.find((row) => row.id === entry.action.transactionId);
    if (!current) return;

    const currentCategoryId = current.categoryId ?? null;
    const expectedCategoryId = entry.action.expectedCategoryId ?? null;
    const expectedIsTransfer = entry.action.expectedIsTransfer ?? false;
    const previousCategoryId = entry.action.previousCategoryId ?? null;
    const previousIsTransfer = entry.action.previousIsTransfer ?? expectedIsTransfer;

    const matchesExpected =
      currentCategoryId === expectedCategoryId && current.isTransfer === expectedIsTransfer;
    const matchesPrevious =
      currentCategoryId === previousCategoryId && current.isTransfer === previousIsTransfer;

    if (matchesExpected) {
      entry.observedExpected = true;
      return;
    }

    if (entry.observedExpected || !matchesPrevious) {
      clearActiveRecategorize();
      emit();
    }
  }

  /**
   * Called on component unmount (e.g., SPA navigation). Commits any pending
   * deferred delete once so confirmed deletions are neither lost nor duplicated.
   */
  function dispose() {
    if (disposed) return;
    disposed = true;
    clearActiveRecategorize();
    if (activeDelete && !activeDelete.settled) {
      const entry = activeDelete;
      void commitDelete(entry);
    }
  }

  return {
    getSnapshot,
    hasPendingDelete,
    scheduleDelete,
    scheduleRecategorize,
    undoActive,
    dismissActive,
    pauseActive,
    resumeActive,
    cancelRecategorize,
    syncPresentIds,
    syncTransactions,
    dispose,
  };
}
