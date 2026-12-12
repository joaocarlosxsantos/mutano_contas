"use client";

import { useLocale } from "@/lib/i18n/context";
import { translateError } from "@/lib/i18n/dictionaries";
import { useTranslation } from "@/lib/i18n/use-translation";


import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useActionState, useState } from "react";
import { MoreHorizontal, Plus, ChevronDown } from "lucide-react";
import { Sheet, useSheetClose } from "@/components/sheet";
import { Field, Input, Select } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/button";
import { createTransaction, createTransfer, type ActionState } from "@/server/actions/transactions";
import { UserMenuFooter } from "@/components/user-menu-footer";
import { NavigationSections } from "@/components/navigation-sections";
import { getNavigationSections, getPrimaryDestinations, isDestinationActive } from "@/components/navigation-model";
import { useUsageProfile } from "@/components/usage-profile";
import { canUseCapability } from "@/lib/usage-profile";
import { todayRef } from "@/lib/dates";
import { suggestCategoryForInput } from "@/lib/categorize";
import { parseMoneyToCents } from "@/lib/money";
import { cn } from "@/lib/cn";
import type { PlainAccount, PlainCategory } from "@/app/(app)/lancamentos/types";

export function BottomNav({ onNew, userName }: { onNew: () => void; userName: string }) {
  const t = useTranslation();
  const locale = useLocale();

  const pathname = usePathname();
  const profile = useUsageProfile();
  const manualEntry = canUseCapability(profile, "manual-entry");
  const primaryDestinations = getPrimaryDestinations(locale);
  const sections = getNavigationSections(profile, "more", locale);
  const destinations = sections.flatMap((section) => section.items);
  const [moreOpen, setMoreOpen] = useState(false);
  const itemClass = "relative flex min-h-12 min-w-0 w-full flex-col items-center justify-center gap-0.5 rounded-lg text-[11px] sm:text-xs font-medium tracking-tight focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)]";
  function destination(item: ReturnType<typeof getPrimaryDestinations>[number]) {
    const active = isDestinationActive(pathname, item.href);
    return <Link key={item.href} href={item.href} aria-label={item.label} title={item.label} aria-current={active ? "page" : undefined}
      className={cn(itemClass, active ? "text-[var(--text)] before:absolute before:inset-x-4 before:top-0 before:h-0.5 before:bg-[var(--acento)]" : "text-[var(--text-subtle)]")}>
      <item.icon aria-hidden="true" className="size-6" strokeWidth={1.5} /><span className="w-full min-w-0 truncate text-center px-0.5">{item.label}</span>
    </Link>;
  }
  return <>
    {/* Keep the standard property alongside the glass recipe's WebKit alias. */}
    <nav aria-label={t("Navegação principal mobile")} style={{ backdropFilter: "blur(20px) saturate(140%)", borderWidth: "1px 0 0" }} className={cn("glass fixed inset-x-0 bottom-0 z-30 grid gap-2 px-2 pt-2 pb-[max(12px,env(safe-area-inset-bottom))] lg:hidden", manualEntry ? "grid-cols-5" : "grid-cols-4")}>
      {primaryDestinations.slice(0, 2).map(destination)}
      {manualEntry && <button type="button" aria-label={t("Novo lançamento")} aria-haspopup="dialog" onClick={onNew}
        className={cn(itemClass, "cursor-pointer bg-[var(--acento)] text-[var(--on-acento)]")}>
        <Plus aria-hidden="true" className="size-6" strokeWidth={1.5} /><span className="w-full min-w-0 truncate text-center px-0.5">{t("Lançar")}</span>
      </button>}
      {destination(primaryDestinations[2])}
      <button type="button" aria-label={t("Mais opções")} aria-haspopup="dialog" aria-expanded={moreOpen}
        onClick={() => setMoreOpen(true)} className={cn(itemClass, "cursor-pointer", (isDestinationActive(pathname, "/usuario") || destinations.some((item) => isDestinationActive(pathname, item.href))) ? "text-[var(--text)] before:absolute before:inset-x-4 before:top-0 before:h-0.5 before:bg-[var(--acento)]" : "text-[var(--text-subtle)]")}>
        <MoreHorizontal aria-hidden="true" className="size-6" strokeWidth={1.5} /><span className="w-full min-w-0 truncate text-center px-0.5">{t("Mais")}</span></button>
    </nav>
    {moreOpen && <Sheet title={t("Mais")} onClose={() => setMoreOpen(false)}>
      <nav aria-label={t("Mais destinos")} className="grid grid-cols-1 gap-2">
        <NavigationSections sections={sections} pathname={pathname} surface="more" onNavigate={() => setMoreOpen(false)} />
      </nav>
      <UserMenuFooter userName={userName} pathname={pathname} onNavigate={() => setMoreOpen(false)} />
    </Sheet>}
  </>;
}

type QuickEntryProps = {
  accounts: PlainAccount[]; categories: PlainCategory[]; onClose: () => void;
};

export function QuickEntry(props: QuickEntryProps) {
  const t = useTranslation();

  const profile = useUsageProfile();
  if (!canUseCapability(profile, "manual-entry")) return null;
  return <Sheet title={t("Novo lançamento")} onClose={props.onClose}><QuickEntryForm {...props} /></Sheet>;
}

function QuickEntryForm({ accounts, categories, onClose }: QuickEntryProps) {
  const t = useTranslation();
  const locale = useLocale();

  const closeSheet = useSheetClose();
  const router = useRouter();
  const [kind, setKind] = useState("EXPENSE");
  const [description, setDescription] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [categoryTouched, setCategoryTouched] = useState(false);
  const [nature, setNature] = useState<"FIXED" | "VARIABLE">("VARIABLE");
  const [showDetails, setShowDetails] = useState(false);

  const visibleCategories = categories.filter((c) => c.kind === kind);
  const selectedCategory = visibleCategories.find((c) => c.id === categoryId) ?? null;

  function onDescriptionChange(value: string) {
    setDescription(value);
    if (kind === "TRANSFER" || categoryTouched) return;
    const suggested = suggestCategoryForInput(value, categories, kind as "INCOME" | "EXPENSE");
    if (suggested) {
      setCategoryId(suggested.id);
      if (suggested.nature) setNature(suggested.nature);
    } else {
      setCategoryId("");
    }
  }

  function onKindChange(nextKind: string) {
    setKind(nextKind);
    setCategoryTouched(false);
    if (nextKind === "TRANSFER") {
      setCategoryId("");
      return;
    }
    const suggested = suggestCategoryForInput(description, categories, nextKind as "INCOME" | "EXPENSE");
    if (suggested) {
      setCategoryId(suggested.id);
      if (suggested.nature) setNature(suggested.nature);
    } else {
      setCategoryId("");
    }
  }
  const [state, action, pending] = useActionState(async (_previous: ActionState, form: FormData): Promise<ActionState> => {
    try {
      const result = kind === "TRANSFER"
        ? await createTransfer(String(form.get("accountId")), String(form.get("toAccountId")), parseMoneyToCents(String(form.get("amount"))), String(form.get("date")), String(form.get("description")))
        : await createTransaction({}, form);
      if (result.ok) { router.refresh(); closeSheet(); }
      return result;
    } catch { return { error: t("Não foi possível salvar. Tente novamente.") }; }
  }, {});
  return <>
    {!accounts.length ? <p className="py-4 text-sm">{t("Cadastre uma conta em")}{" "}<Link href="/contas" replace onClick={onClose} className="underline">{t("Configurações")}</Link>{" "}{t("antes de lançar.")}</p> :
      <form action={action} className="space-y-4 pb-2">
        <fieldset disabled={pending} className="grid grid-cols-3 gap-2">
          <legend className="sr-only">{t("Tipo de lançamento")}</legend>
          {[["EXPENSE", t("Saída")], ["INCOME", t("Entrada")], ["TRANSFER", t("Transferência")]].map(([value, label]) =>
            <button key={value} type="button" aria-pressed={kind === value} onClick={() => onKindChange(value)}
              className={cn("min-h-11 min-w-0 cursor-pointer rounded-xl border px-1 text-xs", kind === value ? "border-[var(--acento)] bg-[var(--surface-2)]" : "border-[var(--line-strong)]")}>{label}</button>)}
        </fieldset>
        <input type="hidden" name="kind" value={kind} />
        <Field label={t("Valor (R$)")}><Input name="amount" inputMode="decimal" required placeholder={t("0,00")} className="tnum" /></Field>
        <div>
          <Field label={t("Descrição")}><Input name="description" required minLength={2} placeholder={t("Ex.: Mercado")} value={description} onChange={(e) => onDescriptionChange(e.target.value)} /></Field>
          {kind !== "TRANSFER" && selectedCategory && !showDetails ? (
            <p className="mt-1.5 text-xs text-[var(--text-muted)]" data-suggested-category="true">
              {t("Categoria sugerida:")} <span className="font-medium text-[var(--text)]">{selectedCategory.name}</span>
            </p>
          ) : null}
        </div>
        <Field label={kind === "TRANSFER" ? t("Conta de origem") : t("Conta")}><Select name="accountId" required>{accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</Select></Field>
        {kind === "TRANSFER" ?
          <Field label={t("Conta de destino")}><Select name="toAccountId" required defaultValue={accounts[1]?.id ?? ""}><option value="" disabled>{t("Selecione a conta")}</option>{accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</Select></Field> : null}

        <button
          type="button"
          onClick={() => setShowDetails((prev) => !prev)}
          aria-expanded={showDetails}
          className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 text-xs font-medium text-[var(--text-brand)] hover:underline"
        >
          <ChevronDown className={cn("size-4 transition-transform", showDetails && "rotate-180")} aria-hidden="true" />
          {showDetails ? t("Ocultar opções") : t("Mais opções")}
        </button>

        <div className={showDetails ? "space-y-4" : "hidden"} data-quick-details={showDetails ? "open" : "closed"}>
          <Field label={t("Data")}><Input name="date" type="date" required defaultValue={todayRef()} /></Field>
          {kind !== "TRANSFER" ? <>
            <Field label={t("Categoria")}><Select key={kind} name="categoryId" value={categoryId} onChange={(e) => { setCategoryId(e.target.value); setCategoryTouched(true); const cat = categories.find((c) => c.id === e.target.value); if (cat) setNature(cat.nature); }}><option value="">{t("Sem categoria")}</option>{visibleCategories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</Select></Field>
            <Field label={t("Tipo de gasto")}><Select name="nature" value={nature} onChange={(e) => setNature(e.target.value as "FIXED" | "VARIABLE")}><option value="VARIABLE">{t("Variável")}</option><option value="FIXED">{t("Fixo")}</option></Select></Field>
            <Field label={t("Notas")}><Input name="notes" maxLength={2000} placeholder={t("Opcional (ex.: detalhes da compra)")} /></Field>
          </> : null}
        </div>
        {state.error && <p role="alert" className="text-sm text-[var(--text-out)]">{translateError(state.error, locale)}</p>}
        <div className="sticky bottom-0 -mx-5 border-t border-[var(--line)] bg-[var(--surface)] px-5 py-3"><SubmitButton className="min-h-12 w-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)]" pendingLabel={t("Salvando…")}>{t("Salvar lançamento")}</SubmitButton></div>
      </form>}
  </>;
}
