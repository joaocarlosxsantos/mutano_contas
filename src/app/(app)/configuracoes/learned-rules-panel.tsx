"use client";

import { useState, useTransition } from "react";
import { Search, Trash2, Wand2 } from "lucide-react";
import { translatePlanning } from "@/lib/i18n/dictionaries/planning";
import { useLocale } from "@/lib/i18n/context";
import {
  applyCategoryRuleToExisting,
  deleteCategoryRule,
  updateCategoryRule,
  type CategoryRuleActionError,
} from "@/server/actions/categorization";
import { Field, Input, Select } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";

export type LearnedRule = {
  id: string;
  normalizedPattern: string;
  categoryId: string;
  categoryName: string | null;
  categoryKind: "INCOME" | "EXPENSE" | null;
  source: "USER" | "AI";
  matchCount: number;
};

type CategoryOption = { id: string; name: string; kind: "INCOME" | "EXPENSE" };

const ERROR_MESSAGES: Record<CategoryRuleActionError, string> = {
  invalid: "Dados inválidos. Revise e tente de novo.",
  rule_not_found: "Regra não encontrada. Atualize a página.",
  category_not_found: "Categoria indisponível. Escolha outra.",
  kind_mismatch: "A categoria precisa ser do mesmo tipo (entrada ou saída) da regra.",
  failed: "Não foi possível atualizar a regra. Tente novamente.",
};

export function LearnedRulesPanel({
  initialRules,
  totalRules,
  categories,
}: {
  initialRules: LearnedRule[];
  totalRules: number;
  categories: CategoryOption[];
}) {
  const locale = useLocale();
  const confirm = useConfirm();
  const [rules, setRules] = useState(initialRules);
  const [syncedInitialRules, setSyncedInitialRules] = useState(initialRules);
  const [query, setQuery] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ id: string; text: string } | null>(null);
  const [, start] = useTransition();

  if (initialRules !== syncedInitialRules) {
    setSyncedInitialRules(initialRules);
    setRules(initialRules);
  }

  const needle = query.trim().toLowerCase();
  const visible = needle
    ? rules.filter(
        (r) =>
          r.normalizedPattern.toLowerCase().includes(needle) ||
          (r.categoryName ?? "").toLowerCase().includes(needle),
      )
    : rules;

  const failMessage = (code: CategoryRuleActionError) => translatePlanning(locale, ERROR_MESSAGES[code]);

  function changeCategory(rule: LearnedRule, categoryId: string) {
    const target = categories.find((c) => c.id === categoryId);
    if (!target || categoryId === rule.categoryId) return;
    setError(null);
    setFeedback(null);
    setBusyId(rule.id);
    start(async () => {
      try {
        const res = await updateCategoryRule(rule.id, categoryId);
        if (!res.ok) {
          setError(failMessage(res.error));
          return;
        }
        setRules((prev) =>
          prev.map((r) =>
            r.id === rule.id
              ? { ...r, categoryId, categoryName: target.name, categoryKind: target.kind, source: "USER", matchCount: 1 }
              : r,
          ),
        );
      } catch {
        setError(translatePlanning(locale, ERROR_MESSAGES.failed));
      } finally {
        setBusyId(null);
      }
    });
  }

  async function remove(rule: LearnedRule) {
    const ok = await confirm({
      title: translatePlanning(locale, "Remover a regra \"{0}\"?", rule.normalizedPattern),
      description: translatePlanning(locale, "A regra deixa de existir. Lançamentos já categorizados não mudam."),
      confirmLabel: translatePlanning(locale, "Remover"),
      tone: "danger",
    });
    if (!ok) return;
    setError(null);
    setFeedback(null);
    setBusyId(rule.id);
    start(async () => {
      try {
        const res = await deleteCategoryRule(rule.id);
        if (!res.ok) {
          setError(failMessage(res.error));
          return;
        }
        setRules((prev) => prev.filter((r) => r.id !== rule.id));
      } catch {
        setError(translatePlanning(locale, ERROR_MESSAGES.failed));
      } finally {
        setBusyId(null);
      }
    });
  }

  function applyToExisting(rule: LearnedRule) {
    setError(null);
    setFeedback(null);
    setBusyId(rule.id);
    start(async () => {
      try {
        const res = await applyCategoryRuleToExisting(rule.id);
        if (!res.ok) {
          setError(failMessage(res.error));
          return;
        }
        const text =
          res.updated > 0
            ? translatePlanning(locale, "{0} lançamentos atualizados", String(res.updated))
            : translatePlanning(locale, "Nenhum lançamento pendente corresponde a esta regra");
        setFeedback({ id: rule.id, text });
      } catch {
        setError(translatePlanning(locale, ERROR_MESSAGES.failed));
      } finally {
        setBusyId(null);
      }
    });
  }

  return (
    <div className="space-y-3">
      {error ? (
        <p role="alert" className="rounded-lg border border-[var(--text-out)]/30 bg-[var(--color-money-out-soft)] px-3 py-2 text-[0.8125rem] text-[var(--text-out)]">
          {error}
        </p>
      ) : null}

      {rules.length ? (
        <Field label={translatePlanning(locale, "Buscar regra")}>
          <div className="relative">
            <Search className="muted pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" aria-hidden />
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="min-h-11 pl-9"
            />
          </div>
        </Field>
      ) : null}

      {!rules.length ? (
        <p className="muted py-4 text-center text-[0.8125rem]">{translatePlanning(locale, "Nenhuma regra aprendida ainda.")}</p>
      ) : !visible.length ? (
        <p className="muted py-4 text-center text-[0.8125rem]">{translatePlanning(locale, "Nenhuma regra corresponde à busca.")}</p>
      ) : (
        <ul className="divide-y rounded-xl border">
          {visible.map((rule) => {
            const busy = busyId === rule.id;
            const options = categories.filter((c) => !rule.categoryKind || c.kind === rule.categoryKind);
            const currentMissing = !options.some((c) => c.id === rule.categoryId);
            return (
              <li key={rule.id} className="space-y-2 px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <p title={rule.normalizedPattern} className="min-w-0 flex-1 break-words text-[0.875rem] font-medium [overflow-wrap:anywhere]">
                    {rule.normalizedPattern}
                  </p>
                  <span className="rounded-full border px-2 py-0.5 text-xs">
                    {rule.source === "AI" ? translatePlanning(locale, "IA") : translatePlanning(locale, "Você")}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Select
                    aria-label={translatePlanning(locale, "Categoria da regra")}
                    className="min-h-11 flex-1 text-sm"
                    value={rule.categoryId}
                    disabled={busy}
                    onChange={(e) => changeCategory(rule, e.target.value)}
                  >
                    {currentMissing ? <option value={rule.categoryId}>{rule.categoryName ?? "—"}</option> : null}
                    {options.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </Select>
                  <Button
                    className="min-h-11"
                    variant="outline"
                    size="sm"
                    type="button"
                    disabled={busy}
                    onClick={() => applyToExisting(rule)}
                  >
                    <Wand2 className="size-4" />
                    {busy ? translatePlanning(locale, "Aplicando…") : translatePlanning(locale, "Aplicar aos sem categoria")}
                  </Button>
                  <button
                    type="button"
                    aria-label={translatePlanning(locale, "Remover regra {0}", rule.normalizedPattern)}
                    disabled={busy}
                    onClick={() => void remove(rule)}
                    className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-lg p-2.5 muted hover:bg-[var(--color-money-out-soft)] hover:text-[var(--text-out)] disabled:opacity-50"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
                {feedback?.id === rule.id ? <p className="muted text-xs">{feedback.text}</p> : null}
              </li>
            );
          })}
        </ul>
      )}

      {totalRules > rules.length ? (
        <p className="muted text-xs">
          {translatePlanning(locale, "Mostrando {0} de {1} regras. Use a busca para encontrar outras.", String(rules.length), String(totalRules))}
        </p>
      ) : null}
    </div>
  );
}
