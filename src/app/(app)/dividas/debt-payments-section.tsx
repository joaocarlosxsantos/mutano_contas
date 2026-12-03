"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MoneyInput } from "@/components/ui/field";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useLocale } from "@/lib/i18n/context";
import { translatePlanning } from "@/lib/i18n/dictionaries/planning";
import { formatDate } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import type { DebtPayment } from "@/lib/debt-payment-note";
import { deleteDebtPayment, registerDebtPayment } from "@/server/actions/debts";
import { DebtExpenseModal } from "./debt-expense-modal";

export function DebtPaymentsSection({ debt }: { debt: { id: string; balanceCents: number; payments: DebtPayment[] } }) {
  const locale = useLocale();
  const t = (key: string) => translatePlanning(locale, key);
  const router = useRouter();
  const confirm = useConfirm();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [manual, setManual] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return <section className="mt-4 border-t pt-4" aria-labelledby={id}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 id={id} className="text-sm font-semibold">{t("Lançar pagamentos")}</h4>
      <Button type="button" size="sm" disabled={pending || debt.balanceCents === 0} onClick={() => setOpen(true)}>{t("Adicionar lançamento")}</Button>
    </div>
    {error && <p role="alert" className="mt-2 text-sm text-[var(--text-out)]">{error}</p>}
    {debt.payments.length ? <ul className="mt-2 divide-y">{debt.payments.map(payment => <li key={payment.id} className="flex items-center gap-3 py-2">
      <div className="min-w-0 flex-1"><p className="break-words text-sm">{payment.note?.trim() || t("Pagamento manual")}</p><p className="muted text-xs">{formatDate(payment.date, locale)}</p></div>
      <span className="tnum shrink-0 text-sm font-medium">{formatCents(payment.amountCents, locale)}</span>
      <button type="button" disabled={pending} aria-label={translatePlanning(locale, "Estornar pagamento de {0}", formatCents(payment.amountCents, locale))} className="muted flex size-11 shrink-0 items-center justify-center rounded-lg hover:bg-[var(--surface-2)]" onClick={async () => {
        if (!await confirm({ title: t("Estornar este pagamento?"), description: t("O valor será devolvido ao saldo devedor."), confirmLabel: t("Estornar"), tone: "danger" })) return;
        start(async () => {
          setError(null);
          try { const result = await deleteDebtPayment(payment.id); if (result.error) setError(result.error); else router.refresh(); }
          catch { setError(t("Não foi possível estornar o pagamento.")); }
        });
      }}><Undo2 className="size-4" /></button>
    </li>)}</ul> : <p className="muted mt-3 text-sm">{t("Nenhum pagamento lançado.")}</p>}
    {debt.balanceCents === 0 ? <p className="muted mt-2 text-sm">{t("Dívida quitada.")}</p> : <button type="button" className="min-h-11 text-sm font-medium text-[var(--text-brand)] hover:underline" aria-expanded={manual} onClick={() => setManual(v => !v)}>{t("Pagamento manual")}</button>}
    {manual && debt.balanceCents > 0 && <form className="mt-2 flex flex-wrap items-end gap-2" action={formData => start(async () => {
      setError(null);
      try { const result = await registerDebtPayment(debt.id, formData); if (result.error) setError(result.error); else { setManual(false); router.refresh(); } }
      catch { setError(t("Não foi possível lançar o pagamento.")); }
    })}>
      <label className="min-w-36 flex-1 text-xs font-medium">{t("Valor pago")}<MoneyInput name="amount" required disabled={pending} placeholder={t("0,00")} className="mt-1 min-h-11" /></label>
      <Button type="submit" size="sm" disabled={pending}>{t("Abater do saldo")}</Button>
    </form>}
    {open && <DebtExpenseModal debtId={debt.id} balanceCents={debt.balanceCents} linkedIds={debt.payments.flatMap(payment => payment.transactionId ? [payment.transactionId] : [])} onClose={() => setOpen(false)} />}
  </section>;
}
