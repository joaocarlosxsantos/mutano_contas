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
};

type InternalRecategorizeEntry = {
  action: PendingRecategorizeAction;
  timer: ReturnType<typeof setTimeout> | null;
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
  let undoing = false;
  let disposed = false;

  function getSnapshot(): UndoSnapshot {
    return {
      active: activeDelete?.action ?? activeRecategorize?.action ?? null,
      hiddenIds: new Set(hiddenIds),
      undoing,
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
    clearTimer(entry.timer);
    entry.timer = null;

    if (activeDelete === entry) {
      activeDelete = null;
      emit();
    }

    try {
      const result = await entry.action.commit();
      if (result && result.error) {
        for (const id of entry.action.hiddenIds) hiddenIds.delete(id);
        emit();
        if (!disposed) entry.action.onCommitError(result.error);
        return;
      }
      if (!disposed) entry.action.onCommitted();
    } catch {
      for (const id of entry.action.hiddenIds) hiddenIds.delete(id);
      emit();
      if (!disposed) entry.action.onCommitError(entry.action.fallbackError);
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

  function scheduleDelete(action: PendingDeleteAction) {
    if (disposed) return;
    flushActiveDelete();
    clearActiveRecategorize();

    for (const id of action.hiddenIds) hiddenIds.add(id);

    const entry: InternalDeleteEntry = {
      action,
      settled: false,
      timer: null,
    };
    activeDelete = entry;
    entry.timer = setTimeout(() => {
      void commitDelete(entry);
    }, windowMs);

    emit();
  }

  function scheduleRecategorize(action: PendingRecategorizeAction) {
    if (disposed) return;
    flushActiveDelete();
    clearActiveRecategorize();

    const entry: InternalRecategorizeEntry = {
      action,
      timer: null,
    };
    activeRecategorize = entry;
    entry.timer = setTimeout(() => {
      if (activeRecategorize === entry) {
        activeRecategorize = null;
        emit();
      }
    }, windowMs);

    emit();
  }

  async function undoActive(): Promise<boolean> {
    if (disposed || undoing) return false;

    if (activeDelete) {
      const entry = activeDelete;
      if (entry.settled) return false;
      entry.settled = true;
      clearTimer(entry.timer);
      entry.timer = null;
      activeDelete = null;
      for (const id of entry.action.hiddenIds) hiddenIds.delete(id);
      emit();
      return true;
    }

    if (activeRecategorize) {
      const entry = activeRecategorize;
      clearTimer(entry.timer);
      entry.timer = null;
      undoing = true;
      emit();

      try {
        const result = await entry.action.undo();
        undoing = false;
        if (activeRecategorize === entry) activeRecategorize = null;
        emit();

        if (result && result.error) {
          if (!disposed) entry.action.onUndoError(result.error);
          return false;
        }
        if (!disposed) entry.action.onUndone();
        return true;
      } catch {
        undoing = false;
        if (activeRecategorize === entry) activeRecategorize = null;
        emit();
        if (!disposed) entry.action.onUndoError(entry.action.fallbackError);
        return false;
      }
    }

    return false;
  }

  function dismissActive() {
    if (disposed || undoing) return;
    if (activeDelete) {
      flushActiveDelete();
      return;
    }
    if (activeRecategorize) {
      clearActiveRecategorize();
      emit();
    }
  }

  /**
   * Prunes IDs that have already disappeared from the server-rendered transaction list
   * after a committed delete so `hiddenIds` never grows unbounded.
   */
  function syncPresentIds(presentIds: ReadonlySet<string>) {
    let changed = false;
    const activeIds = new Set(activeDelete?.action.hiddenIds ?? []);
    for (const id of Array.from(hiddenIds)) {
      if (!presentIds.has(id) && !activeIds.has(id)) {
        hiddenIds.delete(id);
        changed = true;
      }
    }
    if (changed) emit();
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
    scheduleDelete,
    scheduleRecategorize,
    undoActive,
    dismissActive,
    syncPresentIds,
    dispose,
  };
}
