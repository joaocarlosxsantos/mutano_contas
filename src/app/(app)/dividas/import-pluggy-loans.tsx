"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Download, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/sheet";
import { formatCents } from "@/lib/money";
import { useLocale } from "@/lib/i18n/context";
import { translatePlanning } from "@/lib/i18n/dictionaries/planning";
import { importPluggyLoans, listPluggyLoansForImport } from "@/server/actions/open-finance";

type LoanRow = NonNullable<Awaited<ReturnType<typeof listPluggyLoansForImport>>["loans"]>[number];

export function ImportPluggyLoans() {
  const locale = useLocale();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [loans, setLoans] = useState<LoanRow[]>([]);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [partialErrors, setPartialErrors] = useState(0);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");

  async function loadLoans() {
    setLoading(true);
    setError("");
    setFeedback("");
    try {
      const res = await listPluggyLoansForImport();
      if ("error" in res && res.error) {
        setError(res.error);
        setLoans([]);
        return;
      }
      const rows = res.loans ?? [];
      setLoans(rows);
      setPartialErrors(res.partialErrors ?? 0);
      const nextSelected: Record<string, boolean> = {};
      for (const row of rows) {
        if (!row.alreadyExists) nextSelected[row.externalLoanId] = true;
      }
      setSelected(nextSelected);
    } catch {
      setError(translatePlanning(locale, "Não foi possível concluir. Tente novamente."));
      setLoans([]);
    } finally {
      setLoading(false);
    }
  }

  async function handleImport() {
    const chosen = loans.filter((loan) => selected[loan.externalLoanId]);
    if (chosen.length === 0) return;
    setImporting(true);
    setError("");
    setFeedback("");
    try {
      const res = await importPluggyLoans(
        chosen.map((loan) => ({
          name: loan.name,
          creditor: loan.creditor,
          kind: loan.kind,
          balanceCents: loan.balanceCents,
          monthlyRateBps: loan.monthlyRateBps,
          minimumPaymentCents: loan.minimumPaymentCents,
          dueDay: loan.dueDay,
        })),
      );
      if ("error" in res && res.error) {
        setError(res.error);
        return;
      }
      setFeedback(translatePlanning(locale, "{0} empréstimo(s) importado(s) com sucesso.", chosen.length));
      setOpen(false);
      router.refresh();
    } catch {
      setError(translatePlanning(locale, "Não foi possível concluir. Tente novamente."));
    } finally {
      setImporting(false);
    }
  }

  const selectedCount = loans.filter((loan) => selected[loan.externalLoanId]).length;

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="min-h-11 gap-2"
        onClick={() => {
          setOpen(true);
          void loadLoans();
        }}
      >
        <Download className="size-4" />
        {translatePlanning(locale, "Importar da Pluggy")}
      </Button>

      {feedback ? (
        <p role="status" className="text-xs text-[var(--text-in)]">
          {feedback}
        </p>
      ) : null}

      {open ? (
        <Sheet
          title={translatePlanning(locale, "Importar empréstimos da Pluggy")}
          maxWidth="xl"
          onClose={() => setOpen(false)}
        >
          <div className="space-y-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-[var(--text-muted)]">
                {translatePlanning(locale, "Selecione os empréstimos encontrados nas suas conexões Open Finance para acompanhar em Dívidas.")}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={loading || importing}
                onClick={() => void loadLoans()}
                className="min-h-10 gap-1.5 shrink-0 self-start sm:self-auto"
              >
                <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} />
                {translatePlanning(locale, "Atualizar lista")}
              </Button>
            </div>

            {partialErrors > 0 ? (
              <p role="status" className="rounded-lg border border-[var(--line-strong)] bg-[var(--surface-2)] px-3 py-2 text-xs text-[var(--text-warn)]">
                {translatePlanning(locale, "Algumas conexões não responderam; exibindo os empréstimos encontrados.")}
              </p>
            ) : null}

            {error ? (
              <p role="alert" className="rounded-lg border border-[var(--line-strong)] bg-[var(--out-soft)] px-3 py-2 text-xs text-[var(--text-out)]">
                {error}
              </p>
            ) : null}

            {loading ? (
              <p className="py-6 text-center text-xs text-[var(--text-muted)]">
                {translatePlanning(locale, "Buscando empréstimos na Pluggy...")}
              </p>
            ) : loans.length === 0 ? (
              <p className="py-6 text-center text-xs text-[var(--text-muted)]">
                {translatePlanning(locale, "Nenhum empréstimo em aberto encontrado nas conexões Pluggy.")}
              </p>
            ) : (
              <ul className="divide-y divide-[var(--line)] rounded-xl border border-[var(--line)]">
                {loans.map((loan) => {
                  const checked = Boolean(selected[loan.externalLoanId]);
                  return (
                    <li key={loan.externalLoanId} className="p-3.5">
                      <label className="flex cursor-pointer items-start gap-3">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const next = e.target.checked;
                            setSelected((prev) => ({ ...prev, [loan.externalLoanId]: next }));
                          }}
                          className="mt-1 size-4 accent-[var(--text-brand)]"
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-sm font-medium text-[var(--text)]">
                              {loan.name}
                            </span>
                            <span className="tnum text-sm font-semibold text-[var(--text-out)]">
                              {formatCents(loan.balanceCents, locale)}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-muted)]">
                            {loan.creditor ? <span>{loan.creditor}</span> : null}
                            <span>
                              {translatePlanning(locale, "Juros: {0}% a.m.", (loan.monthlyRateBps / 100).toFixed(2))}
                            </span>
                            {loan.minimumPaymentCents > 0 ? (
                              <span>
                                {translatePlanning(locale, "Parcela: {0}", formatCents(loan.minimumPaymentCents, locale))}
                              </span>
                            ) : null}
                            <span>{translatePlanning(locale, "Vencimento dia {0}", loan.dueDay)}</span>
                            {loan.remainingInstallments !== null ? (
                              <span>{translatePlanning(locale, "{0} parcela(s) restante(s)", loan.remainingInstallments)}</span>
                            ) : null}
                            {loan.alreadyExists ? (
                              <span className="rounded bg-[var(--surface-2)] px-1.5 py-0.5 text-[0.6875rem] font-medium text-[var(--text-warn)]">
                                {translatePlanning(locale, "Já cadastrada")}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}

            <div className="flex flex-col gap-2 pt-2 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                disabled={importing}
                onClick={() => setOpen(false)}
                className="min-h-11"
              >
                {translatePlanning(locale, "Fechar")}
              </Button>
              <Button
                type="button"
                disabled={loading || importing || selectedCount === 0}
                onClick={() => void handleImport()}
                className="min-h-11"
              >
                {importing
                  ? translatePlanning(locale, "Importando...")
                  : translatePlanning(locale, "Importar selecionados ({0})", selectedCount)}
              </Button>
            </div>
          </div>
        </Sheet>
      ) : null}
    </>
  );
}
