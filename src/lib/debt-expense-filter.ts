import { normalize } from "./categorize";
import { formatCents, formatCentsPlain, parseMoneyToCents } from "./money";

export type FilterableDebtExpense = {
  description: string;
  amountCents: number;
  accountName: string | null;
  categoryName: string | null;
};

function matchesAmount(amountCents: number, numericQuery: string): boolean {
  const absCents = Math.abs(amountCents);
  const queryCents = Math.abs(parseMoneyToCents(numericQuery));
  if (absCents === queryCents) return true;

  const compact = numericQuery.replace(/\s+/g, "");
  const plainPt = formatCentsPlain(absCents, "pt-BR");
  const plainEn = formatCentsPlain(absCents, "en");
  const formattedPt = formatCents(absCents, "pt-BR")
    .replace(/^[^\d-]+/, "")
    .replace(/\s+/g, "");

  return (
    plainPt.includes(compact) ||
    plainEn.includes(compact) ||
    formattedPt.includes(compact)
  );
}

/**
 * Filtra despesas do modal de dívidas por nome (descrição, conta ou categoria,
 * ignorando maiúsculas e acentos) ou por valor monetário (ex.: "150", "150,00",
 * "150.00", "R$ 150").
 */
export function filterDebtExpenses<T extends FilterableDebtExpense>(
  expenses: readonly T[],
  query: string,
): T[] {
  const trimmed = query.trim();
  if (!trimmed || /^r\$\s*$/i.test(trimmed)) return [...expenses];

  const normalizedQuery = normalize(trimmed);
  const numericQuery = trimmed.replace(/^r\$\s*/i, "").trim();
  const isValueQuery = /\d/.test(numericQuery) && /^[-\d.,\s]+$/.test(numericQuery);

  return expenses.filter((expense) => {
    if (normalizedQuery) {
      const matchesText =
        normalize(expense.description).includes(normalizedQuery) ||
        (expense.accountName ? normalize(expense.accountName).includes(normalizedQuery) : false) ||
        (expense.categoryName ? normalize(expense.categoryName).includes(normalizedQuery) : false);
      if (matchesText) return true;
    }

    if (isValueQuery && matchesAmount(expense.amountCents, numericQuery)) {
      return true;
    }

    return false;
  });
}
