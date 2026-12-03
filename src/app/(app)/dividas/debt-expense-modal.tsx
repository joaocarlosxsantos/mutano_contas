"use client";

import { useEffect, useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { Sheet } from "@/components/sheet";
import { Button } from "@/components/ui/button";
import { currentMonthRef, formatDate, monthLabel, monthRefToParam, shiftMonth } from "@/lib/dates";
import { filterDebtExpenses, type FilterableDebtExpense } from "@/lib/debt-expense-filter";
import { formatCents } from "@/lib/money";
import { useLocale } from "@/lib/i18n/context";
import { translatePlanning } from "@/lib/i18n/dictionaries/planning";
import { registerDebtPaymentFromTransaction } from "@/server/actions/debts";

type Expense = FilterableDebtExpense & { id: string; date: string };

export function DebtExpenseModal({ debtId, balanceCents, linkedIds, onClose }: { debtId: string; balanceCents: number; linkedIds: string[]; onClose: () => void }) {
  const locale = useLocale();
  const t = (key: string) => translatePlanning(locale, key);
  const router = useRouter();
  const searchId = useId();
  const [month, setMonth] = useState(currentMonthRef);
  const [data, setData] = useState<{ month: string; expenses: Expense[] } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [added, setAdded] = useState<Array<{ id: string; amountCents: number }>>([]);
  const [retry, setRetry] = useState(0);
  const [pending, start] = useTransition();
  const param = monthRefToParam(month);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/dividas/despesas?m=${param}`, { signal: controller.signal, cache: "no-store" })
      .then(async response => {
        if (!response.ok) throw new Error();
        const body = await response.json();
        if (!controller.signal.aborted) { setData(body); setLoadError(null); }
      })
      .catch(() => { if (!controller.signal.aborted) { setData({ month: param, expenses: [] }); setLoadError(param); } });
    return () => controller.abort();
  }, [param, retry]);
  const loading = data?.month !== param;
  const pendingPaidCents = added.reduce((sum, item) => (linkedIds.includes(item.id) ? sum : sum + item.amountCents), 0);
  const remainingBalanceCents = Math.max(0, balanceCents - pendingPaidCents);
  const settled = remainingBalanceCents <= 0;
  const hasExpenses = !loading && loadError !== param && (data?.expenses.length ?? 0) > 0;
  const filteredExpenses = hasExpenses ? filterDebtExpenses(data?.expenses ?? [], search) : [];
  return <Sheet title={t("Adicionar lançamento")} onClose={onClose} closeDisabled={pending}>
    <div className="space-y-4 pb-3">
      <div className="flex items-center justify-between gap-2">
        <button type="button" aria-label={t("Mês anterior")} disabled={pending || month.year <= 1000} onClick={() => { setError(null); setSearch(""); setMonth(shiftMonth(month, -1)); }} className="flex size-11 shrink-0 items-center justify-center rounded-lg hover:bg-[var(--surface-2)] disabled:opacity-50"><ChevronLeft className="size-5" /></button>
        <h3 className="text-center text-sm font-semibold capitalize" aria-live="polite">{monthLabel(month, locale)}</h3>
        <button type="button" aria-label={t("Próximo mês")} disabled={pending || month.year >= 9999} onClick={() => { setError(null); setSearch(""); setMonth(shiftMonth(month, 1)); }} className="flex size-11 shrink-0 items-center justify-center rounded-lg hover:bg-[var(--surface-2)] disabled:opacity-50"><ChevronRight className="size-5" /></button>
      </div>
      <div className="space-y-1">
        <p className="muted text-sm">{t("Selecione uma despesa para abater do saldo da dívida.")}</p>
        <p className="muted text-xs">{t("Apenas despesas são listadas (transferências não aparecem).")}</p>
      </div>
      {hasExpenses && (
        <search>
          <label htmlFor={searchId} className="sr-only">{t("Buscar despesa")}</label>
          <div className="relative">
            <Search aria-hidden="true" className="muted pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
            <input
              id={searchId}
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label={t("Buscar despesa")}
              placeholder={t("Buscar por nome ou valor...")}
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              className="input-base min-h-11 w-full pl-9 text-base"
            />
          </div>
        </search>
      )}
      {error && <p role="alert" className="text-sm text-[var(--text-out)]">{error}</p>}
      {added.length > 0 && <p role="status" className="text-sm">{translatePlanning(locale, "Pagamento lançado. Saldo restante: {0}.", formatCents(remainingBalanceCents, locale))}</p>}
      {settled && <p className="muted text-sm">{t("Dívida quitada.")}</p>}
      {loading ? <p role="status">{t("Carregando...")}</p> : loadError === param ? <div role="alert"><p>{t("Não foi possível carregar as despesas.")}</p><Button type="button" onClick={() => { setLoadError(null); setData(null); setRetry(v => v + 1); }}>{t("Tentar novamente")}</Button></div> : data?.expenses.length === 0 ? <p className="muted py-4 text-sm">{t("Nenhuma despesa neste mês.")}</p> : filteredExpenses.length === 0 ? <p role="status" className="muted py-4 text-sm">{t("Nenhuma despesa encontrada para essa busca.")}</p> : <ul className="divide-y" aria-busy={pending}>
        {filteredExpenses.map(expense => {
          const linked = linkedIds.includes(expense.id) || added.some(item => item.id === expense.id);
          return <li key={expense.id} className="py-3">
            <button type="button" disabled={pending || linked || settled} className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg p-2 text-left hover:bg-[var(--surface-2)] disabled:opacity-60" onClick={() => start(async () => {
              setError(null);
              try {
                const result = await registerDebtPaymentFromTransaction(debtId, expense.id);
                if (result.error) setError(result.error);
                else {
                  setAdded(items => [...items, { id: expense.id, amountCents: expense.amountCents }]);
                  router.refresh();
                }
              } catch { setError(t("Não foi possível lançar o pagamento.")); }
            })}>
              <span className="min-w-0 break-words"><span className="block text-sm font-medium">{expense.description}</span><span className="muted block text-xs">{formatDate(expense.date, locale)} · {[expense.accountName, expense.categoryName].filter(Boolean).join(" · ")}</span>{linked && <span className="text-xs font-medium">{t("Já lançado")}</span>}</span>
              <span className="tnum shrink-0 text-sm font-semibold">{formatCents(expense.amountCents, locale)}</span>
            </button>
          </li>;
        })}
      </ul>}
    </div>
  </Sheet>;
}
