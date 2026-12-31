"use client";

import { useUsageProfile } from "@/components/usage-profile";
import { canUseCapability } from "@/lib/usage-profile";
import { EditTransactionForm } from "./edit-transaction-form";
import { useCallback, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeftRight, CreditCard, Pencil, Plus, Repeat, Trash2, Users } from "lucide-react";
import {
  deleteTransaction,
  setTransactionCategory,
  setTransactionCardPayment,
  setTransactionTransfer,
} from "@/server/actions/transactions";
import { deletePluggyTransaction } from "@/server/actions/open-finance";
import { recategorizeUncategorizedTransactions } from "@/server/actions/categorization";
import { formatCents } from "@/lib/money";
import { investmentMovementLabel } from "@/lib/investments";
import { formatDayMonth } from "@/lib/dates";
import { cn } from "@/lib/cn";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Button } from "@/components/ui/button";
import { SensitiveMoney } from "@/components/ui/money";
import { useHideValues } from "@/components/privacy-values";
import { Sheet } from "@/components/sheet";
import { Field, Select } from "@/components/ui/field";
import { Hint } from "@/components/ui/hint";
import { useLocale } from "@/lib/i18n/context";
import { getActivityDict } from "@/lib/i18n/dictionaries/activity";
import { translateServer } from "@/lib/i18n/dictionaries/server";
import { SplitDialog } from "./split-dialog";
import { TransferDialog } from "./transfer-dialog";
import {
  reportDeferredActionCommitted,
  reportDeferredActionError,
  trackInFlightDeletePromise,
} from "@/components/deferred-action-bridge";
import {
  canUndoRecategorization,
  collectDeletedTransactionIds,
  createUndoController,
  type PendingUndoAction,
  type UndoSnapshot,
} from "./undo-controller";
import { UndoToast } from "./undo-toast";
import type { PlainAccount, PlainCategory, PlainTransaction } from "./types";

export function canEditTransaction(
  tx: Pick<PlainTransaction, "origin" | "transferGroupId" | "accountFinanceMode">,
  manualEntry: boolean,
): boolean {
  return (
    manualEntry &&
    tx.origin === "MANUAL" &&
    !tx.transferGroupId &&
    tx.accountFinanceMode === "manual"
  );
}

export function formatUndoMessage(
  action: PendingUndoAction,
  dict: ReturnType<typeof getActivityDict>,
): string {
  if (action.kind === "delete") {
    return action.isPairedTransfer
      ? `${dict["Transferência excluída: "]}"${action.description}"`
      : `${dict["Lançamento excluído: "]}"${action.description}"`;
  }
  return action.nextCategoryName
    ? `${dict["Categoria alterada para "]}"${action.nextCategoryName}".`
    : dict["Categoria removida."];
}

export function TransactionList({
  transactions,
  categories,
  accounts,
  isFilteredByAccount,
  emptyState,
}: {
  transactions: PlainTransaction[];
  categories: PlainCategory[];
  accounts: PlainAccount[];
  isFilteredByAccount?: boolean;
  emptyState?: ReactNode;
}) {
  const locale = useLocale();
  const router = useRouter();
  const dict = getActivityDict(locale);
  const profile = useUsageProfile();
  const manualEntry = canUseCapability(profile, "manual-entry");
  const [transferOpen, setTransferOpen] = useState(false);
  const [recategorizing, startRecategorizing] = useTransition();
  const [categorizationMessage, setCategorizationMessage] = useState("");
  const [undoError, setUndoError] = useState<string | null>(null);
  const [openSheetTxId, setOpenSheetTxId] = useState<string | null>(null);
  const [undoState, setUndoState] = useState<UndoSnapshot>(() => ({
    active: null,
    hiddenIds: new Set<string>(),
    undoing: false,
    hasPendingDelete: false,
  }));
  const controllerRef = useRef<ReturnType<typeof createUndoController> | null>(null);
  const actionSeqRef = useRef(0);
  const mountedRef = useRef(true);

  const getController = useCallback(() => {
    if (!controllerRef.current) {
      controllerRef.current = createUndoController({
        onChange: setUndoState,
      });
    }
    return controllerRef.current;
  }, []);

  useEffect(() => {
    controllerRef.current?.syncTransactions(transactions);
  }, [transactions]);

  useEffect(() => {
    if (!undoState.hasPendingDelete) return;
    function handleBeforeUnload(event: BeforeUnloadEvent) {
      if (!controllerRef.current?.hasPendingDelete()) return;
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [undoState.hasPendingDelete]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      controllerRef.current?.dispose();
      controllerRef.current = null;
    };
  }, []);

  const handleScheduleDelete = useCallback(
    (tx: PlainTransaction) => {
      setUndoError(null);
      const hiddenIds = collectDeletedTransactionIds(transactions, tx);
      const isPluggy = tx.origin === "PLUGGY";
      const isPairedTransfer = Boolean(tx.transferGroupId);
      const actionId = `delete-${++actionSeqRef.current}`;

      getController().scheduleDelete({
        id: actionId,
        kind: "delete",
        transactionId: tx.id,
        hiddenIds,
        description: tx.description,
        isPairedTransfer,
        isPluggy,
        commit: () =>
          isPluggy
            ? trackInFlightDeletePromise(
                deletePluggyTransaction({ transactionId: tx.id, confirmation: "EXCLUIR LANCAMENTO PLUGGY" }),
              )
            : trackInFlightDeletePromise(deleteTransaction(tx.id)),
        onCommitError: (message) => {
          if (mountedRef.current) {
            setUndoError(message);
          } else if (!reportDeferredActionError(message)) {
            router.refresh();
          }
        },
        onCommitted: () => {
          if (mountedRef.current || !reportDeferredActionCommitted()) {
            router.refresh();
          }
        },
        fallbackError: dict["Não foi possível excluir o lançamento. Tente novamente."],
      });
    },
    [dict, getController, router, transactions],
  );

  const handleScheduleRecategorize = useCallback(
    (
      tx: PlainTransaction,
      previousCategoryId: string | null,
      nextCategoryId: string | null,
      nextCategoryName: string | null,
    ) => {
      setUndoError(null);
      const actionId = `recat-${++actionSeqRef.current}`;
      const expectedIsTransfer = nextCategoryId ? false : tx.isTransfer;

      getController().scheduleRecategorize({
        id: actionId,
        kind: "recategorize",
        transactionId: tx.id,
        description: tx.description,
        previousCategoryId,
        expectedCategoryId: nextCategoryId,
        previousIsTransfer: tx.isTransfer,
        expectedIsTransfer,
        previousNature: tx.nature,
        nextCategoryName,
        undo: () =>
          setTransactionCategory(tx.id, previousCategoryId, {
            expectedCategoryId: nextCategoryId,
            expectedIsTransfer,
            restoreNature: tx.nature,
            skipLearning: true,
          }),
        onUndoError: (message) => {
          if (mountedRef.current) {
            setUndoError(message);
            router.refresh();
          } else if (!reportDeferredActionError(message)) {
            router.refresh();
          }
        },
        onUndone: () => {
          if (mountedRef.current || !reportDeferredActionCommitted()) {
            router.refresh();
          }
        },
        fallbackError: dict["Não foi possível desfazer a alteração de categoria. Tente novamente."],
      });
    },
    [dict, getController, router],
  );

  const handleCancelRecategorize = useCallback((transactionId?: string) => {
    controllerRef.current?.cancelRecategorize(transactionId);
  }, []);

  const handleUndo = useCallback(() => {
    setUndoError(null);
    void getController().undoActive();
  }, [getController]);

  const handleDismissUndo = useCallback(() => {
    getController().dismissActive();
  }, [getController]);

  const handlePauseUndo = useCallback(() => {
    controllerRef.current?.pauseActive();
  }, []);

  const handleResumeUndo = useCallback(() => {
    controllerRef.current?.resumeActive();
  }, []);

  const visibleTransactions = undoState.hiddenIds.size > 0
    ? transactions.filter((t) => !undoState.hiddenIds.has(t.id))
    : transactions;
  const grouped = groupByDate(visibleTransactions);

  const activeUndo = undoState.active;
  const showInlineUndoInSheet = Boolean(activeUndo && openSheetTxId === activeUndo.transactionId);
  const undoMessage = activeUndo ? formatUndoMessage(activeUndo, dict) : null;

  const floatingFeedback = (
    <>
      {undoError ? (
        <div role="alert" className="border-b border-[var(--line)] px-4 py-2">
          <Hint tone="warn" className="flex items-center justify-between gap-2">
            <span>{undoError}</span>
            <button
              type="button"
              onClick={() => setUndoError(null)}
              className="ml-auto min-h-11 min-w-11 shrink-0 cursor-pointer text-xs font-medium hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)]"
            >
              {dict["Fechar"]}
            </button>
          </Hint>
        </div>
      ) : null}
      {activeUndo && undoMessage && !showInlineUndoInSheet ? (
        <UndoToast
          actionKey={activeUndo.id}
          message={undoMessage}
          undoLabel={dict["Desfazer"]}
          undoingLabel={dict["Desfazendo…"]}
          closeLabel={dict["Fechar"]}
          undoing={undoState.undoing}
          onUndo={handleUndo}
          onDismiss={handleDismissUndo}
          onPause={handlePauseUndo}
          onResume={handleResumeUndo}
          allowEscapeDismiss={activeUndo.kind !== "delete"}
          autoFocusUndo={activeUndo.kind === "delete"}
          variant="floating"
        />
      ) : null}
    </>
  );

  if (transactions.length === 0 && emptyState) {
    return (
      <>
        {floatingFeedback}
        {emptyState}
      </>
    );
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--surface)] px-4 py-2.5">
        <span className="text-xs font-semibold tracking-normal text-[var(--text-muted)]">
          {dict["Lançamentos"]}
        </span>
        <div className="flex max-w-full flex-wrap items-center gap-2">
          {visibleTransactions.some((transaction) => !transaction.categoryId && !transaction.isTransfer && !(transaction.isCard && transaction.isCardPayment)) ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={recategorizing}
              onClick={() =>
                startRecategorizing(async () => {
                  handleCancelRecategorize();
                  try {
                    const result = await recategorizeUncategorizedTransactions();
                    if (!result || !result.ok) {
                      setCategorizationMessage(dict["Falha ao categorizar."]);
                      return;
                    }
                    if (result.updated === 0) {
                      setCategorizationMessage(
                        dict["Nenhum lançamento novo pôde ser categorizado automaticamente; escolha a categoria de 1 deles para o sistema aprender."],
                      );
                      return;
                    }
                    setCategorizationMessage(
                      translateServer(
                        locale,
                        "{0} categorizados · {1} por seu histórico, {2} por regras",
                        result.updated,
                        result.counts.user,
                        result.counts.rule + result.counts.dictionary,
                      ),
                    );
                    router.refresh();
                  } catch {
                    setCategorizationMessage(dict["Falha ao categorizar."]);
                  }
                })
              }
              className="min-h-11 min-w-11 cursor-pointer text-xs"
            >
              {recategorizing ? dict["Categorizando…"] : dict["Categorizar não categorizados"]}
            </Button>
          ) : null}
          {manualEntry && <>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              const composer = document.querySelector<HTMLInputElement>('input[name="description"]');
              composer?.focus();
              composer?.scrollIntoView({ behavior: "smooth", block: "center" });
            }}
            className="hidden min-h-11 min-w-11 cursor-pointer gap-1 text-xs text-[var(--text-muted)] hover:text-[var(--text)] md:inline-flex"
          >
            <Plus className="size-3.5" />
            {dict["Novo lançamento"]}
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setTransferOpen(true)}
            aria-label={dict["Nova transferência"]}
            className="min-h-11 min-w-11 cursor-pointer gap-1.5 text-xs font-medium text-[var(--text-brand)] hover:bg-[var(--color-save-soft)]"
          >
            <ArrowLeftRight className="size-3.5" />
            <span className="hidden sm:inline">{dict["Nova transferência"]}</span>
          </Button>
          </>}
        </div>
      </div>
      {categorizationMessage ? <p role="status" className="border-b border-[var(--line)] px-4 py-2 text-xs text-[var(--text-muted)]">{categorizationMessage}</p> : null}
      {floatingFeedback}

      {visibleTransactions.length === 0 && emptyState ? (
        emptyState
      ) : (
        <div className="divide-y divide-[var(--line)]">
          {grouped.map(([date, items]) => {
            const dayTotalCents = items
              .filter((t) => !t.isTransfer && !(t.isCard && t.isCardPayment))
              .reduce(
                (acc, t) => acc + (t.kind === "INCOME" ? t.amountCents : -t.amountCents),
                0,
              );
            return (
              <div key={date}>
                <div className="flex items-center justify-between border-y border-[var(--line)] bg-[var(--surface-2)] px-4 py-1.5 text-xs font-medium text-[var(--text-muted)]">
                  <span className="capitalize">{formatDayMonth(date, locale)}</span>
                  <SensitiveMoney
                    cents={Math.abs(dayTotalCents)}
                    prefix={dayTotalCents > 0 ? "+ " : dayTotalCents < 0 ? "− " : ""}
                    locale={locale}
                    className={cn(
                      "tnum font-mono text-xs font-semibold",
                      dayTotalCents > 0
                        ? "text-[var(--text-in)]"
                        : dayTotalCents < 0
                          ? "text-[var(--text-out)]"
                          : "text-[var(--text-muted)]",
                    )}
                  />
                </div>
                <ul className="divide-y divide-[var(--line)]">
                  {items.map((t) => (
                    <Row
                      key={t.id}
                      tx={t}
                      categories={categories}
                      isFilteredByAccount={isFilteredByAccount}
                      onScheduleDelete={handleScheduleDelete}
                      onScheduleRecategorize={handleScheduleRecategorize}
                      onCancelRecategorize={handleCancelRecategorize}
                      onSheetOpenChange={(open) => setOpenSheetTxId(open ? t.id : (prev) => (prev === t.id ? null : prev))}
                      inlineUndo={
                        showInlineUndoInSheet && activeUndo?.transactionId === t.id && undoMessage
                          ? {
                              actionKey: activeUndo.id,
                              message: undoMessage,
                              undoing: undoState.undoing,
                              onUndo: handleUndo,
                              onDismiss: handleDismissUndo,
                              onPause: handlePauseUndo,
                              onResume: handleResumeUndo,
                            }
                          : null
                      }
                    />
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      )}

      {transferOpen && manualEntry ? (
        <TransferDialog
          isOpen={transferOpen}
          onClose={() => setTransferOpen(false)}
          accounts={accounts}
        />
      ) : null}
    </div>
  );
}

function Row({
  tx,
  categories,
  isFilteredByAccount,
  onScheduleDelete,
  onScheduleRecategorize,
  onCancelRecategorize,
  onSheetOpenChange,
  inlineUndo,
}: {
  tx: PlainTransaction;
  categories: PlainCategory[];
  isFilteredByAccount?: boolean;
  onScheduleDelete: (tx: PlainTransaction) => void;
  onScheduleRecategorize: (
    tx: PlainTransaction,
    previousCategoryId: string | null,
    nextCategoryId: string | null,
    nextCategoryName: string | null,
  ) => void;
  onCancelRecategorize: (transactionId?: string) => void;
  onSheetOpenChange: (open: boolean) => void;
  inlineUndo: {
    actionKey: string;
    message: string;
    undoing: boolean;
    onUndo: () => void;
    onDismiss: () => void;
    onPause: () => void;
    onResume: () => void;
  } | null;
}) {
  const locale = useLocale();
  const router = useRouter();
  const dict = getActivityDict(locale);
  const { hidden } = useHideValues();
  const profile = useUsageProfile();
  const manualEntry = canUseCapability(profile, "manual-entry");
  const [pending, start] = useTransition();
  const [splitOpen, setSplitOpen] = useState(false);
  const [categoryOpen, setCategoryOpenState] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const confirm = useConfirm();
  const setCategoryOpen = useCallback(
    (open: boolean) => {
      setCategoryOpenState(open);
      onSheetOpenChange(open);
    },
    [onSheetOpenChange],
  );
  const options = categories.filter((c) => c.kind === tx.kind);
  const canSplit = tx.kind === "EXPENSE" && !tx.isTransfer;
  const isSplit = Boolean(tx.splits && tx.splits.length > 0);
  const isPairedTransfer = Boolean(tx.transferGroupId);
  const isCardBillPaymentCredit = tx.isCard && tx.kind === "INCOME" && Boolean(tx.isCardPayment);
  const canEdit = canEditTransaction(tx, manualEntry);

  const showSignedTransfer = isPairedTransfer && Boolean(isFilteredByAccount);
  const isNeutralValue = (tx.isTransfer && !showSignedTransfer) || isCardBillPaymentCredit;

  const valueSignal = isNeutralValue
    ? ""
    : tx.kind === "INCOME"
      ? "+"
      : "−";

  const valueColorClass = isNeutralValue
    ? "text-[var(--text-muted)]"
    : tx.kind === "INCOME"
      ? "text-[var(--text-in)]"
      : "text-[var(--text-out)]";

  const displayName = isPairedTransfer && !isFilteredByAccount && tx.transferRoute
    ? tx.transferRoute
    : tx.accountName;

  function runRowAction(action: () => Promise<unknown>, fallbackMessage: string) {
    setActionError(null);
    onCancelRecategorize(tx.id);
    start(async () => {
      try {
        const result = (await action()) as { error?: string } | void;
        if (result?.error) {
          setActionError(result.error);
          return;
        }
        router.refresh();
      } catch {
        setActionError(fallbackMessage);
      }
    });
  }

  function chooseCategory(value: string) {
    const nextCategoryId = value || null;
    const previousCategoryId = tx.categoryId ?? null;
    if (nextCategoryId === previousCategoryId) return;

    const nextCategoryName = nextCategoryId
      ? (options.find((c) => c.id === nextCategoryId)?.name ?? null)
      : null;

    setActionError(null);
    start(async () => {
      try {
        const result = (await setTransactionCategory(tx.id, nextCategoryId)) as { error?: string } | void;
        if (result?.error) {
          setActionError(result.error);
          return;
        }
        if (canUndoRecategorization(tx)) {
          onScheduleRecategorize(tx, previousCategoryId, nextCategoryId, nextCategoryName);
        }
        router.refresh();
      } catch {
        setActionError(dict["Não foi possível alterar a categoria. Tente novamente."]);
      }
    });
  }

  const rowActions = <>
      {canSplit ? (
        <button
          type="button"
          aria-label={
            isSplit
              ? `${dict["Editar divisão de "]}${tx.description}`
              : `${dict["Dividir "]}${tx.description}`
          }
          title={
            isSplit
              ? `${dict["Dividido com "]}${tx.splits!.length}${dict[" pessoa(s). Clique para editar"]}`
              : dict["Dividir despesa com outras pessoas"]
          }
          disabled={pending}
          onClick={() => {
            setCategoryOpen(false);
            setSplitOpen(true);
          }}
          className={["inline-flex items-center justify-center",["min-h-11 min-w-11", cn(
            "shrink-0 cursor-pointer rounded-[var(--radius-xs)] p-1.5 transition-colors hover:bg-[var(--surface-2)]",
            isSplit ? "text-[var(--text-brand)]" : "text-[var(--text-muted)] hover:text-[var(--text)]",
          )].filter(Boolean).join(" ")].filter(Boolean).join(" ")}
        >
          <Users className="size-3.5" />
        </button>
      ) : null}

      {!isPairedTransfer && tx.origin !== "PLUGGY" ? (
        <button
          type="button"
          aria-label={
            tx.isTransfer
              ? `${dict["Voltar a contar "]}${tx.description}${dict[" nos totais"]}`
              : `${dict["Marcar "]}${tx.description}${dict[" como transferência"]}`
          }
          title={
            tx.isTransfer
              ? dict["Voltar a contar nos totais"]
              : dict["Marcar como transferência entre contas suas"]
          }
          disabled={pending}
          onClick={() => {
            setCategoryOpen(false);
            runRowAction(
              () => setTransactionTransfer(tx.id, !tx.isTransfer),
              dict["Não foi possível atualizar a transferência. Tente novamente."],
            );
          }}
          className={["inline-flex items-center justify-center",["min-h-11 min-w-11", cn(
            "shrink-0 cursor-pointer rounded-[var(--radius-xs)] p-1.5 transition-colors hover:bg-[var(--surface-2)]",
            tx.isTransfer ? "text-[var(--text-brand)]" : "text-[var(--text-muted)]",
          )].filter(Boolean).join(" ")].filter(Boolean).join(" ")}
        >
          <ArrowLeftRight className="size-3.5" />
        </button>
      ) : null}

      {tx.origin !== "PLUGGY" ? <button
        type="button"
        aria-label={`${dict["Excluir "]}${tx.description}`}
        disabled={pending}
        onClick={async () => {
          setCategoryOpen(false);
          const ok = await confirm({
            title: isPairedTransfer
              ? `${dict["Excluir transferência \""]}${tx.description}${dict["\"?"]}`
              : `${dict["Excluir \""]}${tx.description}${dict["\"?"]}`,
            description: isPairedTransfer
              ? dict["Isto apaga as duas pernas da transferência (origem e destino)."]
              : undefined,
            confirmLabel: dict["Excluir"],
            tone: "danger",
          });
          if (!ok) return;
          onScheduleDelete(tx);
        }}
        className="inline-flex items-center justify-center min-h-11 min-w-11 shrink-0 cursor-pointer rounded-[var(--radius-xs)] p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--color-money-out-soft)] hover:text-[var(--text-out)]"
      >
        <Trash2 className="size-3.5" />
      </button> : <button
        type="button"
        aria-label={`${dict["Excluir lançamento Pluggy "]}${tx.description}`}
        disabled={pending}
        onClick={async () => {
          setCategoryOpen(false);
          const ok = await confirm({
            title: `${dict["Excluir lançamento importado \""]}${tx.description}${dict["\"?"]}`,
            description: dict["Você terá alguns segundos para desfazer. Depois disso, o lançamento será removido e ficará bloqueado contra reimportação na próxima sincronização."],
            confirmLabel: dict["Excluir lançamento"],
            tone: "danger",
          });
          if (!ok) return;
          onScheduleDelete(tx);
        }}
        className="inline-flex items-center justify-center min-h-11 min-w-11 shrink-0 cursor-pointer rounded-[var(--radius-xs)] p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--color-money-out-soft)] hover:text-[var(--text-out)]"
      >
        <Trash2 className="size-4" />
      </button>}

  </>;

  return (
    <li id={`transaction-${tx.id}`} className={cn("flex min-h-14 scroll-mt-24 flex-wrap items-center gap-2 px-4 py-3 transition-opacity target:bg-[var(--surface-2)]", pending && "opacity-50")}>
      <span
        className="hidden size-2 shrink-0 rounded-full md:block"
        style={{ background: isCardBillPaymentCredit ? "var(--text-muted)" : (tx.categoryColor ?? "var(--text-muted)") }}
        aria-hidden
      />

      <div className="min-w-[140px] flex-1">
        <button type="button" aria-haspopup="dialog" onClick={() => setCategoryOpen(true)} className="min-h-11 max-w-full cursor-pointer text-left text-sm font-medium text-[var(--text)]" aria-label={`${dict["Ver "]}${tx.description}`}>
          <span className="block line-clamp-2 break-words">{tx.description}</span><span className="block text-xs font-normal text-[var(--text-muted)] md:hidden">{isCardBillPaymentCredit ? dict["pagamento de fatura"] : (tx.categoryName ?? dict["Sem categoria"])}</span>
        </button>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--text-muted)]">
          {!isCardBillPaymentCredit && (!tx.isTransfer || tx.origin === "PLUGGY") ? (
            <select
              aria-label={dict["Categoria"]}
              value={tx.categoryId ?? ""}
              disabled={pending}
              onChange={(e) => chooseCategory(e.target.value)}
              className="hidden min-h-11 max-w-full cursor-pointer rounded-xl border bg-[var(--surface-2)] px-3 text-base md:block"
            >
              <option value="">{dict["Sem categoria"]}</option>
              {options.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          ) : null}

          {tx.externalStatus === "PENDING" ? <span className="rounded bg-[var(--color-warn-soft)] px-1.5 py-0.5 text-xs font-medium text-[var(--text-warn)]">{dict["provisório · pendente"]}</span> : null}

          {tx.accountType === "INVESTMENT" ? <span className="rounded-[var(--radius-xs)] bg-[var(--surface-2)] px-1.5 py-0.5 text-xs ring-1 ring-[var(--border)] ring-inset">{translateServer(locale, investmentMovementLabel(tx) ?? "Investimento")}</span> : null}

          {tx.isTransfer ? (
            <span
              className="inline-flex items-center gap-1 rounded-[var(--radius-xs)] bg-[var(--color-save-soft)] px-1.5 py-0.5 text-xs font-medium text-[var(--text-brand)]"
              title={dict["Movimento entre contas suas — fora dos totais"]}
            >
              <ArrowLeftRight className="size-3" />
              {dict["transferência"]}
            </span>
          ) : tx.kind === "EXPENSE" ? (
            <span className="rounded-[var(--radius-xs)] bg-[var(--surface-2)] px-1.5 py-0.5 text-xs ring-1 ring-[var(--border)] ring-inset">
              {tx.nature === "FIXED" ? dict["fixo"] : dict["variável"]}
            </span>
          ) : null}
          {tx.isCard && !tx.isTransfer ? (
            <span
              className="inline-flex items-center gap-1 rounded-[var(--radius-xs)] bg-[var(--color-warn-soft)] px-1.5 py-0.5 text-xs font-medium text-[var(--text-warn)]"
              title={dict["Compra no cartão — demonstrativo"]}
            >
              <CreditCard className="size-3" />
              {dict["cartão"]}
            </span>
          ) : null}
          {tx.isCardPayment ? <span className="rounded bg-[var(--color-save-soft)] px-1.5 py-0.5 text-xs font-medium text-[var(--text-brand)]" title={dict["Conta no cash; excluído do accrual"]}>{dict["pagamento de fatura"]}</span> : null}
          {tx.possibleCardPayment ? <span className="muted text-xs" title={dict["Valor ou data próximos de uma fatura de cartão; sugestão sem classificação automática"]}>{dict["possível pagamento de fatura"]}</span> : null}
          {tx.origin && tx.origin !== "MANUAL" && !tx.isCard && tx.accountType !== "INVESTMENT" && tx.kind === "EXPENSE" ? <button type="button" disabled={pending} aria-pressed={Boolean(tx.isCardPayment)} onClick={() => runRowAction(() => setTransactionCardPayment(tx.id, !tx.isCardPayment), dict["Não foi possível atualizar o pagamento de fatura. Tente novamente."])} className="min-h-11 min-w-11 cursor-pointer rounded border px-1.5 py-0.5 text-xs text-[var(--text-brand)] hover:bg-[var(--surface-2)]">{tx.isCardPayment ? dict["Desmarcar pagamento"] : dict["Marcar pagamento"]}</button> : null}
          {tx.installmentNumber && tx.installmentTotal ? (
            <span
              className="rounded-[var(--radius-xs)] bg-[var(--color-save-soft)] px-1.5 py-0.5 text-xs font-medium text-[var(--text-brand)]"
              title={dict["Compra parcelada"]}
            >
              {dict["parcela "]}{tx.installmentNumber}/{tx.installmentTotal}
            </span>
          ) : null}
          {tx.recurringRuleId ? (
            <span
              className="inline-flex items-center gap-1 rounded-[var(--radius-xs)] bg-[var(--surface-2)] px-1.5 py-0.5 text-xs ring-1 ring-[var(--border)] ring-inset"
              title={dict["Gerado por uma recorrência"]}
            >
              <Repeat className="size-3" />
              {dict["recorrente"]}
            </span>
          ) : null}
          {isSplit ? (
            <span
              className="inline-flex items-center gap-1 rounded-[var(--radius-xs)] bg-[var(--color-save-soft)] px-1.5 py-0.5 text-xs font-medium text-[var(--text-brand)]"
              title={
                hidden
                  ? `${dict["Dividido com "]}${tx.splits!.length}${dict[" pessoa(s). Clique para editar"]}`
                  : tx.splits!.map((s) => `${s.name}: ${formatCents(s.amountCents, locale)}`).join(", ")
              }
            >
              <Users className="size-3" />
              {dict["dividido com "]}{tx.splits!.length}
            </span>
          ) : null}
          <span className="truncate text-xs">{displayName}</span>
        </div>
      </div>

      <div className="ml-auto flex max-w-full shrink-0 items-center gap-2">
        <div className="shrink-0 text-right">
          <SensitiveMoney
            cents={tx.amountCents}
            prefix={valueSignal ? `${valueSignal} ` : ""}
            locale={locale}
            className={cn("tnum font-mono block text-sm font-semibold", valueColorClass)}
          />
          {isSplit ? (
            <span
              className="tnum font-mono block text-xs text-[var(--text-muted)]"
              title={dict["Sua parte nesta despesa"]}
            >
              {dict["sua parte: "]}<SensitiveMoney cents={tx.myShareCents ?? tx.amountCents} locale={locale} />
            </span>
          ) : null}
        </div>

        {canEdit ? (
          <button
            type="button"
            aria-haspopup="dialog"
            aria-label={`${dict["Editar "]}${tx.description}`}
            disabled={pending}
            onClick={() => setCategoryOpen(true)}
            className="inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center gap-1 rounded-lg border border-[var(--line)] bg-[var(--surface-2)] px-2.5 text-xs font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-3)] hover:text-[var(--text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)] disabled:opacity-40 md:hidden"
          >
            <Pencil className="size-3.5" aria-hidden="true" />
            <span>{dict["Editar"]}</span>
          </button>
        ) : null}
      </div>

      <div className="hidden items-center gap-2 md:flex">{rowActions}</div>

      {splitOpen ? (
        <SplitDialog
          isOpen={splitOpen}
          onClose={() => setSplitOpen(false)}
          transaction={tx}
          initialSplits={tx.splits}
        />
      ) : null}
      {actionError ? (
        <div role="alert" className="w-full pt-1">
          <Hint tone="warn" className="flex items-center justify-between gap-2">
            <span>{actionError}</span>
            <button
              type="button"
              onClick={() => setActionError(null)}
              className="ml-auto min-h-11 min-w-11 shrink-0 cursor-pointer text-xs font-medium hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)]"
            >
              {dict["Fechar"]}
            </button>
          </Hint>
        </div>
      ) : null}
      {categoryOpen && <Sheet title={dict["Detalhes do lançamento"]} onClose={() => setCategoryOpen(false)}>
        <p className="mb-3 break-words text-sm">{tx.description}</p>
        <p className={`tnum mb-4 text-display ${valueColorClass}`}>
          <SensitiveMoney
            cents={tx.amountCents}
            prefix={valueSignal ? `${valueSignal} ` : ""}
            locale={locale}
          />
        </p>
        {canEdit && (
          <EditTransactionForm
            transaction={tx}
            onSaved={() => {
              onCancelRecategorize(tx.id);
              setCategoryOpen(false);
              router.refresh();
            }}
          />
        )}
        {isCardBillPaymentCredit ? (
          <p className="text-sm text-[var(--text-muted)]">{dict["Pagamento de fatura do cartão — fora das receitas."]}</p>
        ) : !tx.isTransfer || tx.origin === "PLUGGY" ? <Field label={dict["Categoria"]}>
          <Select value={tx.categoryId ?? ""} disabled={pending} onChange={(e) => chooseCategory(e.target.value)}>
            <option value="">{dict["Sem categoria"]}</option>{options.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
          </Select>
        </Field> : <p className="text-sm text-[var(--text-muted)]">{dict["Transferência entre contas."]}</p>}
        {inlineUndo ? (
          <UndoToast
            actionKey={inlineUndo.actionKey}
            message={inlineUndo.message}
            undoLabel={dict["Desfazer"]}
            undoingLabel={dict["Desfazendo…"]}
            closeLabel={dict["Fechar"]}
            undoing={inlineUndo.undoing}
            onUndo={inlineUndo.onUndo}
            onDismiss={inlineUndo.onDismiss}
            onPause={inlineUndo.onPause}
            onResume={inlineUndo.onResume}
            variant="inline"
          />
        ) : null}
        {actionError ? (
          <div role="alert" className="mt-3">
            <Hint tone="warn" className="flex items-center justify-between gap-2">
              <span>{actionError}</span>
              <button
                type="button"
                onClick={() => setActionError(null)}
                className="ml-auto min-h-11 min-w-11 shrink-0 cursor-pointer text-xs font-medium hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)]"
              >
                {dict["Fechar"]}
              </button>
            </Hint>
          </div>
        ) : null}
        <div className="mt-4 flex flex-wrap gap-2">{rowActions}</div>
        <Button type="button" className="mt-4 min-h-11 w-full" onClick={() => setCategoryOpen(false)}>{dict["Concluir"]}</Button>
      </Sheet>}
    </li>
  );
}

function groupByDate(items: PlainTransaction[]): [string, PlainTransaction[]][] {
  const map = new Map<string, PlainTransaction[]>();
  for (const t of items) {
    const list = map.get(t.date) ?? [];
    list.push(t);
    map.set(t.date, list);
  }
  return [...map.entries()];
}
