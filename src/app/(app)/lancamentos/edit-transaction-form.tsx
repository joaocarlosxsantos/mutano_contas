"use client";

import { useActionState, useState } from "react";
import { editManualTransaction } from "@/server/actions/edit-transaction";
import { Field, Input } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/button";
import { formatCentsPlain } from "@/lib/money";
import { useLocale } from "@/lib/i18n/context";
import { getActivityDict } from "@/lib/i18n/dictionaries/activity";
import type { PlainTransaction } from "./types";

export function EditTransactionForm({ transaction, onSaved }: { transaction: PlainTransaction; onSaved: () => void }) {
  const locale = useLocale();
  const dict = getActivityDict(locale);
  const initialAmount = formatCentsPlain(transaction.amountCents, locale);
  const txKey = `${transaction.id}|${transaction.description}|${initialAmount}|${transaction.date}`;
  const [syncedKey, setSyncedKey] = useState(txKey);
  const [description, setDescription] = useState(transaction.description);
  const [amount, setAmount] = useState(initialAmount);
  const [date, setDate] = useState(transaction.date);

  if (txKey !== syncedKey) {
    setSyncedKey(txKey);
    setDescription(transaction.description);
    setAmount(initialAmount);
    setDate(transaction.date);
  }

  const [state, action, pending] = useActionState(async (_previous: { error?: string; ok?: boolean }, form: FormData) => {
    try {
      const result = await editManualTransaction({
        id: transaction.id,
        description: form.get("description"),
        amount: form.get("amount"),
        date: form.get("date"),
      });
      if (result.ok) onSaved();
      return result;
    } catch {
      return { error: locale === "en" ? "Could not save changes. Try again." : "Não foi possível salvar as alterações. Tente novamente." };
    }
  }, {});
  return <form action={action} className="mb-5 space-y-4" aria-busy={pending}>
    <fieldset disabled={pending} className="space-y-4">
      <Field label={dict["Descrição"]}><Input name="description" required minLength={2} maxLength={255} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label={dict["Valor (R$)"]}><Input name="amount" required inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label={dict["Data"]}><Input name="date" required type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      </div>
    </fieldset>
    {state.error && <p role="alert" className="text-sm text-[var(--text-out)]">{state.error}</p>}
    <SubmitButton pendingLabel={dict["Salvando…"]}>{dict["Salvar alterações"]}</SubmitButton>
  </form>;
}
