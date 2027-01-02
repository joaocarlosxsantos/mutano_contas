import { db } from "@/db";
import { getUsageProfile } from "@/server/usage-profile";
import { canUseCapability } from "@/lib/usage-profile";
import { MobileDisclosure } from "@/components/ui/mobile-disclosure";
import { CreditCard, Receipt } from "lucide-react";
import { requireUserId } from "@/lib/auth";
import {
  getAccounts,
  getCategories,
  getReceivablesByPerson,
  getRecurringStatus,
  getTransactionSplits,
  getTransactions,
  getTransferCounterparts,
} from "@/server/queries";
import { monthRange, monthRefFromParam, monthRefToParam, monthLabel } from "@/lib/dates";
import { hasPossibleCardPaymentMatch } from "@/server/open-finance/schemas";
import { getCardInvoicesForMatching } from "@/server/open-finance/card-invoices";
import { loadCardInvoicePaymentCandidates, loadCardPaymentCreditSignals } from "@/server/card-payments";
import {
  computeCardInvoicePaidCents,
  invoiceCycleBoundsFromDueDate,
  isCardInvoicePaymentTransaction,
  matchBankDebitToCardPaymentCredit,
  matchCardPaymentDebit,
} from "@/lib/import-filters";
import { invoiceDueDateForRef } from "@/lib/card-refunds";
import { PageHeader } from "@/components/page-header";
import { RecurringBanner } from "@/components/recurring-banner";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty";
import { Hint } from "@/components/ui/hint";
import { Money } from "@/components/ui/money";
import { type Locale } from "@/lib/i18n/config";
import { getActivityDict } from "@/lib/i18n/dictionaries/activity";
import { TransactionComposer } from "./transaction-composer";
import { TransactionList } from "./transaction-list";
import { ReceivablesSection } from "./receivables-section";
import { Filters } from "./filters";
import { LancamentosHeaderActions } from "./lancamentos-header-actions";
import { computeMultiCardInvoiceTotals } from "./invoice-totals";

async function resolveLocale(): Promise<Locale> {
  try {
    const { getLocale } = await import("@/lib/i18n/server");
    return await getLocale();
  } catch {
    return "pt-BR";
  }
}

export async function generateMetadata() {
  const locale = await resolveLocale();
  const dict = getActivityDict(locale);
  return { title: dict["Lançamentos"] };
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export default async function TransactionsPage({
  searchParams,
}: {
  searchParams: Promise<{
    m?: string;
    cat?: string;
    kind?: string;
    nature?: string;
    q?: string;
    acc?: string;
    accountId?: string;
    from?: string;
    to?: string;
  }>;
}) {
  const locale = await resolveLocale();
  const dict = getActivityDict(locale);
  const userId = await requireUserId();
  const profile = await getUsageProfile(userId);
  const manualEntry = canUseCapability(profile, "manual-entry");
  const sp = await searchParams;
  const ref = monthRefFromParam(sp.m);

  const customRange =
    sp.from && sp.to && ISO_DATE.test(sp.from) && ISO_DATE.test(sp.to) && sp.from <= sp.to
      ? { from: sp.from, to: sp.to }
      : null;

  const isFilteredByAccount = Boolean(
    sp.accountId || (sp.acc && sp.acc !== "CARD" && sp.acc !== "OTHER"),
  );

  // Expande a busca de créditos de pagamento no cartão em ±5 dias nas bordas do período
  // para cobrir pareamentos na virada de mês (ex.: débito em 31/12 e crédito em 02/01)
  // e manter o pareamento mesmo quando a lista está filtrada por conta bancária.
  const CARD_SIGNAL_EDGE_MS = 5 * 86_400_000;
  const { start: signalBaseStart, end: signalBaseEnd } = customRange
    ? {
        start: new Date(`${customRange.from}T00:00:00.000Z`),
        end: new Date(`${customRange.to}T23:59:59.999Z`),
      }
    : (() => {
        const range = monthRange(ref);
        return { start: range.start, end: new Date(range.end.getTime() - 1) };
      })();
  const cardSignalStart = new Date(signalBaseStart.getTime() - CARD_SIGNAL_EDGE_MS);
  const cardSignalEnd = new Date(signalBaseEnd.getTime() + CARD_SIGNAL_EDGE_MS);

  const [accounts, categories, rawTransactions, recurring, receivables, cardInvoices, cardPaymentSignals] = await Promise.all([
    getAccounts(userId),
    getCategories(userId),
    getTransactions(
      userId,
      {
        ref: customRange ? undefined : ref,
        dateFrom: customRange?.from,
        dateTo: customRange?.to,
        categoryId: sp.cat && sp.cat !== "NONE" ? sp.cat : undefined,
        uncategorized: sp.cat === "NONE",
        accountId: sp.accountId || (sp.acc && sp.acc !== "CARD" && sp.acc !== "OTHER" ? sp.acc : undefined),
        accountKind: sp.acc === "CARD" || sp.acc === "OTHER" ? sp.acc : undefined,
        kind: sp.kind === "INCOME" || sp.kind === "EXPENSE" ? sp.kind : undefined,
        nature: sp.nature === "FIXED" || sp.nature === "VARIABLE" ? sp.nature : undefined,
        search: sp.q || undefined,
      },
      customRange ? 1000 : 300,
    ),
    getRecurringStatus(userId, ref),
    getReceivablesByPerson(userId, ref),
    getCardInvoicesForMatching(userId),
    loadCardPaymentCreditSignals(userId, cardSignalStart, cardSignalEnd, db),
  ]);

  const txIds = rawTransactions.map((t) => t.id);
  const transferGroupIds = Array.from(
    new Set(
      rawTransactions
        .map((t) => t.transferGroupId)
        .filter((id): id is string => Boolean(id)),
    ),
  );

  const [splitsMap, counterpartsMap] = await Promise.all([
    getTransactionSplits(userId, txIds),
    getTransferCounterparts(userId, transferGroupIds),
  ]);

  // Em 'todas as contas', mostra uma linha por grupo de transferência
  const seenTransferGroups = new Set<string>();
  const displayedTransactions: typeof rawTransactions = [];

  for (const t of rawTransactions) {
    if (t.transferGroupId && !isFilteredByAccount) {
      if (seenTransferGroups.has(t.transferGroupId)) {
        continue;
      }
      seenTransferGroups.add(t.transferGroupId);
      displayedTransactions.push(t);
    } else {
      displayedTransactions.push(t);
    }
  }

  const plain = displayedTransactions.map((t) => {
    const splits = (splitsMap.get(t.id) ?? []).map((s) => ({
      id: s.id,
      name: s.name,
      phone: s.phone,
      amountCents: s.amountCents,
    }));
    const othersSum = splits.reduce((acc, s) => acc + s.amountCents, 0);
    const myShareCents = splits.length > 0 ? Math.max(0, t.amountCents - othersSum) : t.amountCents;

    const counterpart = t.transferGroupId ? counterpartsMap.get(t.transferGroupId) : null;
    let transferRoute: string | null = null;
    if (t.transferGroupId && counterpart) {
      const fromName = counterpart.fromAccountName || t.accountName;
      const toName = counterpart.toAccountName || dict["Conta destino"];
      transferRoute = `${fromName} → ${toName}`;
    }

    return {
      id: t.id,
      date: t.date.toISOString().slice(0, 10),
      description: t.description,
      amountCents: t.amountCents,
      kind: t.kind as "INCOME" | "EXPENSE",
      nature: t.nature as "FIXED" | "VARIABLE",
      categoryId: t.categoryId,
      categoryName: t.categoryName,
      categoryColor: t.categoryColor,
      accountId: t.accountId,
      accountName: t.accountName,
      accountFinanceMode: t.accountFinanceMode,
      isCard: t.accountType === "CREDIT_CARD",
      accountType: t.accountType,
      notes: t.notes,
      isTransfer: t.isTransfer,
      externalStatus: t.externalStatus,
      origin: t.origin,
      isCardPayment: t.isCardPayment || isCardInvoicePaymentTransaction({
        accountType: t.accountType,
        kind: t.kind,
        description: t.description,
        isCardPayment: t.isCardPayment,
      }),
      possibleCardPayment: false,
      transferGroupId: t.transferGroupId,
      transferRoute,
      fromAccountName: counterpart?.fromAccountName ?? null,
      toAccountName: counterpart?.toAccountName ?? null,
      recurringRuleId: t.recurringRuleId,
      installmentGroupId: t.installmentGroupId,
      installmentNumber: t.installmentNumber,
      installmentTotal: t.installmentTotal,
      splits,
      myShareCents,
    };
  });

  const matchedCardSignalIndexes = new Set<number>();
  for (const transaction of plain) {
    const bankAccount = transaction.accountType === "CHECKING" || transaction.accountType === "SAVINGS";
    const sameConditions = bankAccount && !transaction.isCard && transaction.kind === "EXPENSE";
    const matchedCardCredit = sameConditions && !transaction.isCardPayment && transaction.origin !== "MANUAL"
      && matchBankDebitToCardPaymentCredit(
        { date: transaction.date, amountCents: transaction.amountCents, description: transaction.description },
        cardPaymentSignals,
        matchedCardSignalIndexes,
      ) !== null;
    transaction.possibleCardPayment = sameConditions && (
      hasPossibleCardPaymentMatch({ date: transaction.date, amountCents: transaction.amountCents, origin: transaction.origin ?? "", isCardPayment: Boolean(transaction.isCardPayment) }, cardInvoices)
      || (!transaction.isCardPayment && transaction.origin !== "MANUAL" && (
        matchCardPaymentDebit({ date: transaction.date, amountCents: transaction.amountCents, description: transaction.description }, cardInvoices) !== "none"
        || matchedCardCredit
      ))
    );
  }

  const plainCategories = categories.map((c) => ({
    id: c.id,
    name: c.name,
    kind: c.kind as "INCOME" | "EXPENSE",
    nature: c.nature as "FIXED" | "VARIABLE",
    color: c.color,
    keywords: c.keywords,
  }));

  const selectedAccountId =
    sp.accountId || (sp.acc && sp.acc !== "CARD" && sp.acc !== "OTHER" ? sp.acc : undefined);
  const cardAccounts = accounts.filter((a) => a.type === "CREDIT_CARD");
  const selectedAccount = selectedAccountId
    ? accounts.find((a) => a.id === selectedAccountId)
    : undefined;
  const isCardView = sp.acc === "CARD" || selectedAccount?.type === "CREDIT_CARD";
  const isCardInvoiceView =
    !customRange && isCardView && !sp.cat && !sp.kind && !sp.nature && !sp.q;

  const plainAccounts = accounts.filter((account) => account.financeMode === "manual").map((a) => ({ id: a.id, name: a.name }));
  const uncategorized = plain.filter((t) => !t.categoryId && !t.isTransfer && !(t.isCard && t.isCardPayment)).length;

  const cash = plain.filter((t) => !t.isTransfer && !t.isCard);
  const card = plain.filter((t) => !t.isTransfer && t.isCard && !t.isCardPayment);

  const entrouCents = sumByKind(cash, "INCOME");
  const saiuCents = sumByKind(cash, "EXPENSE");
  const cartaoCents = Math.max(0, sumByKind(card, "EXPENSE") - sumByKind(card, "INCOME"));
  const sobrouCents = entrouCents - saiuCents;

  let cardPaidCents = 0;
  let cardRemainingCents = Math.max(0, cartaoCents - cardPaidCents);
  if (isCardInvoiceView) {
    const targetCards = selectedAccount?.type === "CREDIT_CARD" ? [selectedAccount] : cardAccounts;
    if (targetCards.length > 0) {
      const refStr = monthRefToParam(ref);
      const { start: refStart, end: refEnd } = monthRange(ref);
      const invoicePayWindowStart = new Date(refStart.getTime() - 35 * 86_400_000);
      const invoicePayWindowEnd = new Date(refEnd.getTime() + 15 * 86_400_000);
      const paymentCandidates = await loadCardInvoicePaymentCandidates(
        userId,
        invoicePayWindowStart,
        invoicePayWindowEnd,
        db,
      );
      const allCards = cardAccounts.map((c) => ({
        cardId: c.id,
        cardName: c.name,
        institution: c.institution,
      }));
      const fallbackStart = refStart.toISOString().slice(0, 10);
      const fallbackEnd = new Date(refEnd.getTime() - 1).toISOString().slice(0, 10);
      const paidByCardId = new Map<string, number>();

      for (const targetCard of targetCards) {
        const dueDate = invoiceDueDateForRef(refStr, targetCard.dueDay);
        const bounds = dueDate
          ? invoiceCycleBoundsFromDueDate(dueDate, targetCard.closingDay, targetCard.dueDay)
          : null;
        paidByCardId.set(
          targetCard.id,
          computeCardInvoicePaidCents(
            {
              cardId: targetCard.id,
              cardName: targetCard.name,
              institution: targetCard.institution,
              invoiceRef: refStr,
              dueDate,
              periodStart: bounds?.periodStart ?? fallbackStart,
              closesOn: bounds?.closesOn ?? fallbackEnd,
            },
            paymentCandidates,
            { cardCount: cardAccounts.length, allCards },
          ),
        );
      }

      const totals = computeMultiCardInvoiceTotals(targetCards, card, paidByCardId);
      cardPaidCents = totals.paidCents;
      cardRemainingCents = totals.remainingCents;
    } else {
      cardPaidCents = plain
        .filter((t) => !t.isTransfer && t.isCard && t.isCardPayment && t.kind === "INCOME")
        .reduce((acc, t) => acc + t.amountCents, 0);
      cardRemainingCents = Math.max(0, cartaoCents - cardPaidCents);
    }
  }

  return (
    <>
      <PageHeader
        title={dict["Lançamentos"]}
        description={dict["Registro de entradas e saídas por conta e categoria."]}
        action={
          <LancamentosHeaderActions
            monthRef={ref}
            customRange={customRange}
            accounts={plainAccounts}
          />
        }
      />

      {manualEntry && (<RecurringBanner
        monthRef={ref}
        monthName={monthLabel(ref, locale)}
        count={recurring.pending.length}
        incomeCents={recurring.pendingIncomeCents}
        expenseCents={recurring.pendingExpenseCents}
      />)}

      <div className="mb-5 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-4">
          <Filters
            categories={plainCategories}
            accounts={accounts.map((account) => ({ id: account.id, name: account.name, type: account.type }))}
            userId={userId}
          />

          {uncategorized > 0 ? (
            <Hint tone="info">
              {uncategorized}
              {customRange
                ? dict[" lançamento(s) sem categoria nesse período. Selecione a categoria direto na lista."]
                : dict[" lançamento(s) sem categoria neste mês. Selecione a categoria direto na lista."]}
            </Hint>
          ) : null}

          {customRange && plain.length >= 1000 ? (
            <Hint tone="warn">
              {dict["Mostrando os 1.000 lançamentos mais recentes. Estreite o período ou use a busca."]}
            </Hint>
          ) : null}

          <Card className="min-w-0 p-0">
            <TransactionList
              transactions={plain}
              categories={plainCategories}
              accounts={plainAccounts}
              isFilteredByAccount={isFilteredByAccount}
              emptyState={
                <EmptyState
                  icon={Receipt}
                  title={customRange ? dict["Nada lançado nesse período"] : `${dict["Nada lançado em "]}${monthLabel(ref, locale)}`}
                  description={manualEntry ? dict["Use o botão + para lançar ou importe um extrato."] : dict["Conecte e sincronize suas contas pelo Open Finance."]}
                />
              }
            />
          </Card>
        </div>

        <div className="space-y-4 lg:sticky lg:top-6 lg:self-start">
          <Card className="min-w-0">
            {isCardInvoiceView ? (
              <ul className="mb-4 border-b border-[var(--line)] pb-4 text-[0.8125rem]">
                <li
                  className="flex items-baseline justify-between gap-3 py-1"
                  title={dict["Compras líquidas de estornos nesta fatura"]}
                >
                  <span className="muted inline-flex items-center gap-1.5">
                    <CreditCard className="size-3.5" />
                    {dict["Compras na fatura"]}
                  </span>
                  <Money cents={cartaoCents} size="sm" className="font-semibold" />
                </li>
                {cardPaidCents > 0 ? (
                  <li className="flex items-baseline justify-between gap-3 py-1">
                    <span className="muted">{dict["Já pago"]}</span>
                    <Money cents={cardPaidCents} tone="in" size="sm" className="font-semibold" />
                  </li>
                ) : null}
                <li className="mt-2 flex items-baseline justify-between gap-3 border-t border-[var(--line)] pt-2">
                  <span className="muted">{dict["Saldo da fatura"]}</span>
                  <Money
                    cents={cardRemainingCents}
                    tone={cardRemainingCents === 0 && cartaoCents > 0 ? "in" : undefined}
                    size="sm"
                    className={
                      cardRemainingCents > 0
                        ? "font-semibold text-[var(--text-warn)]"
                        : "font-semibold"
                    }
                  />
                </li>
              </ul>
            ) : (
              <ul className="mb-4 border-b border-[var(--line)] pb-4 text-[0.8125rem]">
                <li className="flex items-baseline justify-between gap-3 py-1">
                  <span className="muted">{dict["Entrou"]}</span>
                  <Money cents={entrouCents} tone="in" size="sm" className="font-semibold" />
                </li>
                <li className="flex items-baseline justify-between gap-3 py-1">
                  <span className="muted">{dict["Saiu"]}</span>
                  <Money cents={saiuCents} tone="out" size="sm" className="font-semibold" />
                </li>
                <li
                  className="mt-2 flex items-baseline justify-between gap-3 border-t border-[var(--line)] pt-2"
                  title={
                    !customRange && !isCardView
                      ? dict["Compras no cartão pela data do mês — use a aba Cartão para ver a fatura completa"]
                      : dict["Compras no cartão — saem da conta quando a fatura é paga"]
                  }
                >
                  <span className="muted inline-flex items-center gap-1.5">
                    <CreditCard className="size-3.5" />
                    {!customRange && !isCardView ? dict["Cartão (no mês)"] : dict["Cartão"]}
                  </span>
                  <Money cents={cartaoCents} size="sm" className="font-semibold text-[var(--text-warn)]" />
                </li>
                <li className="mt-2 flex items-baseline justify-between gap-3 border-t border-[var(--line)] pt-2">
                  <span className="muted">{dict["Sobrou"]}</span>
                  <Money cents={sobrouCents} tone={sobrouCents < 0 ? "out" : undefined} size="sm" className="font-semibold" />
                </li>
              </ul>
            )}
            {manualEntry && (<MobileDisclosure label={dict["Novo lançamento"]}><TransactionComposer categories={plainCategories} accounts={plainAccounts} /></MobileDisclosure>)}
          </Card>

          <ReceivablesSection
            locale={locale}
            receivables={receivables}
            monthName={monthLabel(ref, locale)}
          />
        </div>
      </div>
    </>
  );
}

function sumByKind(items: { kind: "INCOME" | "EXPENSE"; amountCents: number }[], kind: "INCOME" | "EXPENSE") {
  return items.filter((t) => t.kind === kind).reduce((acc, t) => acc + t.amountCents, 0);
}
