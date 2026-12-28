"use client";

import { useRef, useState, useTransition } from "react";
import { CheckCircle2, FileUp, Loader2 } from "lucide-react";
import { commitImport, previewImport, type PreviewRow } from "@/server/actions/import";
import { MobileDisclosure } from "@/components/ui/mobile-disclosure";
import { Card, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/field";
import { Hint } from "@/components/ui/hint";
import { formatDate, monthLabel, monthRefFromParam, todayRef } from "@/lib/dates";
import { useLocale } from "@/lib/i18n/context";
import { getActivityDict } from "@/lib/i18n/dictionaries/activity";
import { ImportReview } from "./import-review";
import { cn } from "@/lib/cn";

type Account = { id: string; name: string; type: string };
type Category = { id: string; name: string; kind: "INCOME" | "EXPENSE"; nature: "FIXED" | "VARIABLE"; color: string };

function currentMonthValue(): string {
  return todayRef().slice(0, 7);
}

/**
 * Resolve o estado da conta selecionada na importação.
 * Sem prévia aberta, atualiza automaticamente para a primeira conta disponível
 * quando a conta atual deixa de existir. Com prévia aberta, NÃO troca de conta
 * silenciosamente — mantém o ID ausente e sinaliza bloqueio da confirmação.
 */
export function resolveImportAccountState(
  accounts: Account[],
  accountId: string,
  hasPreview: boolean,
) {
  const selectedAccount = accounts.find((a) => a.id === accountId) ?? null;
  const accountMissingForPreview = hasPreview && !selectedAccount;
  const nextAccountId =
    !hasPreview && !selectedAccount ? (accounts[0]?.id ?? "") : accountId;
  return {
    selectedAccount,
    accountMissingForPreview,
    nextAccountId,
    isCard: selectedAccount?.type === "CREDIT_CARD",
  };
}

export function ImportWizard({ accounts, categories }: { accounts: Account[]; categories: Category[] }) {
  const locale = useLocale();
  const dict = getActivityDict(locale);
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const [invertSign, setInvertSign] = useState(false);
  const [invoiceMonth, setInvoiceMonth] = useState(currentMonthValue);
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileContent, setFileContent] = useState<string | null>(null);
  const [rows, setRows] = useState<PreviewRow[] | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [columns, setColumns] = useState<Record<string, string> | undefined>();
  const [period, setPeriod] = useState<{ start: string; end: string } | null>(null);
  const [existingInPeriod, setExistingInPeriod] = useState(0);
  const [replacePeriod, setReplacePeriod] = useState(true);
  const [suggestInvertSign, setSuggestInvertSign] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedCount, setSavedCount] = useState<number | null>(null);
  const [replacedCount, setReplacedCount] = useState<number | null>(null);
  const [pending, start] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);

  const hasPreview = rows !== null;
  const { selectedAccount, accountMissingForPreview, nextAccountId, isCard } =
    resolveImportAccountState(accounts, accountId, hasPreview);
  if (nextAccountId !== accountId) {
    setAccountId(nextAccountId);
  }

  async function runPreview(name: string, content: string, nextInvertSign: boolean) {
    const targetAccountId = selectedAccount?.id ?? nextAccountId;
    if (!targetAccountId) {
      setError(dict["Cadastre uma conta em Configurações antes de importar um extrato."]);
      return;
    }
    setError(null);
    setSavedCount(null);
    setReplacedCount(null);
    setFileName(name);
    setFileContent(content);

    start(async () => {
      try {
        const result = await previewImport({
          fileName: name,
          content,
          accountId: targetAccountId,
          invertSign: nextInvertSign,
          invoiceMonth: isCard ? invoiceMonth : undefined,
        });
        if (result.error) {
          setError(result.error);
          setRows(null);
          return;
        }
        setRows(result.rows ?? []);
        setWarnings(result.warnings ?? []);
        setColumns(result.detectedColumns);
        setPeriod(result.period ?? null);
        setExistingInPeriod(result.existingInPeriod ?? 0);
        setReplacePeriod(true);
        setSuggestInvertSign(result.suggestInvertSign ?? false);
      } catch {
        setError(locale === "en" ? "Could not read the import file. Try again." : "Não foi possível ler o arquivo de importação. Tente novamente.");
        setRows(null);
      }
    });
  }

  async function handleFile(file: File) {
    if (!selectedAccount) {
      setError(dict["Cadastre uma conta em Configurações antes de importar um extrato."]);
      return;
    }
    if (isCard && !invoiceMonth) {
      setError(dict["Escolha o mês de referência da fatura antes de importar."]);
      return;
    }
    try {
      const content = await file.text();
      await runPreview(file.name, content, invertSign);
    } catch {
      setError(locale === "en" ? "Could not read the import file. Try again." : "Não foi possível ler o arquivo de importação. Tente novamente.");
    }
  }

  function acceptInvertSignSuggestion() {
    if (!fileName || !fileContent) return;
    setInvertSign(true);
    void runPreview(fileName, fileContent, true);
  }

  function toggleRow(index: number) {
    setRows((prev) =>
      prev ? prev.map((r, i) => (i === index ? { ...r, duplicate: !r.duplicate } : r)) : prev,
    );
  }

  function toggleTransfer(index: number) {
    setRows((prev) =>
      prev
        ? prev.map((r, i) =>
            i === index ? { ...r, isTransfer: !r.isTransfer, categoryId: r.isTransfer ? r.categoryId : null } : r,
          )
        : prev,
    );
  }

  function changeCategory(index: number, categoryId: string) {
    const cat = categories.find((c) => c.id === categoryId);
    setRows((prev) =>
      prev
        ? prev.map((r, i) =>
            i === index ? { ...r, categoryId: categoryId || null, nature: cat?.nature ?? r.nature } : r,
          )
        : prev,
    );
  }

  function confirm() {
    if (!rows || !fileName) return;
    if (!selectedAccount) {
      setError(
        locale === "en"
          ? "The selected account is no longer available. Choose another account before confirming."
          : "A conta selecionada não está mais disponível. Escolha outra conta antes de confirmar.",
      );
      return;
    }
    setError(null);
    start(async () => {
      try {
        const result = await commitImport({
          fileName,
          accountId: selectedAccount.id,
          source: fileName.toLowerCase().endsWith(".ofx") ? "OFX" : "CSV",
          rows,
          invoiceMonth: isCard ? invoiceMonth : undefined,
          replacePeriod: existingInPeriod > 0 ? replacePeriod : false,
        });
        if (result.error) {
          setError(result.error);
          return;
        }
        setSavedCount(result.saved ?? 0);
        setReplacedCount(result.replaced ?? 0);
        setRows(null);
        setFileName(null);
        setFileContent(null);
        setPeriod(null);
        setExistingInPeriod(0);
        setSuggestInvertSign(false);
        if (inputRef.current) inputRef.current.value = "";
      } catch {
        setError(locale === "en" ? "Could not finish the import. Try again." : "Não foi possível concluir a importação. Tente novamente.");
      }
    });
  }

  const selected = rows?.filter((r) => !r.duplicate).length ?? 0;
  const ignored = (rows?.length ?? 0) - selected;

  return (
    <div className="space-y-4">
      <Card className="min-w-0">
        <CardHeader title={dict["1. Escolha a conta e o arquivo"]} />

        <MobileDisclosure label={dict["Escolher conta e arquivo"]}>
        <div className={cn("grid grid-cols-1 gap-4", isCard ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
          <Field label={dict["Conta que vai receber os lançamentos"]}>
            <Select className="min-h-12 min-w-0 max-w-full text-base!" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              {accountMissingForPreview ? (
                <option value={accountId} disabled>
                  {locale === "en"
                    ? "Selected account is no longer available"
                    : "Conta selecionada não está mais disponível"}
                </option>
              ) : null}
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
          </Field>

          {isCard ? (
            <Field
              label={dict["Mês de referência da fatura"]}
              hint={dict["Parcela vai para esse mês (dia original preservado). Compra à vista mantém a data real de compra do arquivo."]}
            >
              <input
                type="month"
                value={invoiceMonth}
                onChange={(e) => setInvoiceMonth(e.target.value)}
                className="min-h-12 min-w-0 max-w-full text-base! input-base h-[42px]"
              />
            </Field>
          ) : null}

          <Field label={dict["Ajuste de sinal"]} hint={dict["Use quando a prévia mostrar gastos como entradas."]}>
            <label className="min-h-11 flex h-[42px] cursor-pointer items-center gap-2.5 rounded-xl border bg-[var(--surface-2)] px-3.5">
              <input
                type="checkbox"
                checked={invertSign}
                onChange={(e) => {
                  const next = e.target.checked;
                  setInvertSign(next);
                  if (fileName && fileContent) void runPreview(fileName, fileContent, next);
                }}
                className="size-4 accent-[var(--color-brand-600)]"
              />
              <span className="text-[0.8125rem]">{dict["Inverter sinal dos valores"]}</span>
            </label>
          </Field>
        </div>

        <label
          className={cn(
            "mt-4 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-4 sm:px-6 sm:py-10 text-center transition-colors hover:bg-[var(--surface-2)]",
            (pending || !selectedAccount || (isCard && !invoiceMonth)) && "pointer-events-none opacity-60",
          )}
        >
          <input
            ref={inputRef}
            type="file"
            accept=".csv,.ofx,.txt,text/csv"
            className="sr-only"
            disabled={!selectedAccount || (isCard && !invoiceMonth)}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleFile(file);
            }}
          />
          {pending ? (
            <Loader2 className="mb-3 size-6 animate-spin opacity-60" />
          ) : (
            <FileUp className="mb-3 size-6 opacity-60" />
          )}
          <p className="max-w-full break-words text-[0.9375rem] font-medium [overflow-wrap:anywhere]">
            {fileName ?? dict["Clique para escolher o arquivo"]}
          </p>
          <p className="muted mt-1 text-[0.8125rem]">
            {isCard
              ? `${dict["As linhas serão vinculadas à fatura de "]}${monthLabel(monthRefFromParam(invoiceMonth), locale)}${dict[". Compras à vista e primeiras parcelas mantêm a data do arquivo. As parcelas seguintes usam a data da cobrança."]}`
              : dict["Aceita CSV e OFX de extrato bancário — cada linha entra com a própria data do arquivo."]}
          </p>
        </label>
        </MobileDisclosure>
      </Card>

      {error ? <Hint tone="warn">{error}</Hint> : null}

      {savedCount !== null ? (
        <Card className="min-w-0">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="size-6 text-[var(--text-in)]" />
            <div>
              <p className="text-[0.9375rem] font-semibold">
                {savedCount}{dict[" lançamento(s) importado(s) com sucesso"]}
              </p>
              <p className="muted text-[0.8125rem]">
                {replacedCount ? (
                  <>
                    {replacedCount}{dict[" lançamento(s) de uma importação anterior desse período foram substituídos. "]}
                  </>
                ) : null}
                {dict["Confira em Lançamentos — as categorias sugeridas podem ser trocadas a qualquer momento."]}
              </p>
            </div>
          </div>
        </Card>
      ) : null}

      {rows ? (
        <Card className="min-w-0">
          <CardHeader
            title={dict["2. Confira antes de gravar"]}
            subtitle={`${selected}${dict[" linha(s) serão importadas · "]}${ignored}${dict[" ignorada(s). Desmarque o que não quiser trazer."]}`}
            action={
              <Button
                className="min-h-11 min-w-11"
                onClick={confirm}
                disabled={pending || selected === 0 || accountMissingForPreview || !selectedAccount}
              >
                {pending ? dict["Importando..."] : `${dict["Importar"]} ${selected}`}
              </Button>
            }
          />

          {accountMissingForPreview ? (
            <Hint tone="warn" className="mb-3">
              {locale === "en"
                ? "The account selected for this preview is no longer available. Confirmation is blocked until you choose another account."
                : "A conta selecionada para esta prévia não está mais disponível. A confirmação foi bloqueada até você escolher outra conta."}
            </Hint>
          ) : null}

          {columns ? (
            <p className="muted mb-3 text-xs">
              {dict["Colunas detectadas — data: "]}<strong>{columns.data}</strong>{dict[" · descrição: "]}<strong>{columns.descricao}</strong>{dict[" · valor: "]}<strong>{columns.valor}</strong>
            </p>
          ) : null}

          {suggestInvertSign ? (
            <Hint tone="tip" title={dict["Os valores parecem estar ao contrário"]} className="mb-3">
              <p className="mb-2">
                {dict["A maioria das linhas dessa fatura virou entrada — é bem comum o cartão exportar os gastos como valor positivo. Marcar \"inverter sinal\" deve corrigir."]}
              </p>
              <Button className="min-h-11 min-w-11" type="button" size="sm" variant="outline" onClick={acceptInvertSignSuggestion}>
                {dict["Marcar \"inverter sinal\" e atualizar prévia"]}
              </Button>
            </Hint>
          ) : null}

          {warnings.map((w) => (
            <Hint
              key={w}
              tone={
                /já existir|já cobrem esse período|já fazem parte dessa fatura|may already exist|already cover this period|already belong to this statement/.test(w)
                  ? "warn"
                  : "info"
              }
              className="mb-3"
            >
              {w}
            </Hint>
          ))}

          {existingInPeriod > 0 && period ? (
            <label className="min-h-11 mb-4 flex cursor-pointer items-start gap-2.5 rounded-xl border bg-[var(--surface-2)] px-3.5 py-3 text-[0.8125rem]">
              <input
                type="checkbox"
                checked={replacePeriod}
                onChange={(e) => setReplacePeriod(e.target.checked)}
                className="mt-0.5 size-4 accent-[var(--color-brand-600)]"
              />
              <span>
                <span className="block font-medium">
                  {isCard
                    ? `${dict["Substituir os "]}${existingInPeriod}${dict[" lançamento(s) já importado(s) antes para essa fatura ("]}${monthLabel(monthRefFromParam(invoiceMonth), locale)})`
                    : `${dict["Substituir os "]}${existingInPeriod}${dict[" lançamento(s) já importado(s) entre "]}${formatDate(period.start, locale)} e ${formatDate(period.end, locale)}`}
                </span>
                <span className="muted mt-0.5 block">
                  {replacePeriod
                    ? dict["Marcado: eles serão apagados e trocados pelos desta importação — o jeito certo de reimportar o mesmo extrato."]
                    : dict["Desmarcado: os antigos ficam como estão, e só o que for novo entra (nada de outra importação é tocado; lançamentos digitados à mão nunca são apagados de qualquer forma)."]}
                </span>
              </span>
            </label>
          ) : null}

          <ImportReview rows={rows} categories={categories} onToggle={toggleRow} onCategory={changeCategory} onTransfer={toggleTransfer} />
        </Card>
      ) : null}
    </div>
  );
}
