function foldInvestmentText(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
}

const TAX_OR_FEE_PATTERN = /\b(IOF|IRRF|IR\s+RETIDO|IMPOSTO|TAXA\s+(?:DE\s+)?ADMINISTRACAO|TAXA\s+DE\s+CUSTODIA)\b/;
const EARNINGS_PATTERN = /\b(REND(?:IMENTO)?|REND\s+PAGO|DIVIDENDO|JUROS\s+SOBRE\s+CAPITAL|JCP)\b/;
const INVESTMENT_PRODUCT_PATTERN = /(?:CDB|RDB|LCI|LCA|CRI|CRA|LC|TESOURO(?:\s+DIRETO)?|FUNDO|POUPANCA|CAIXINHAS?|COFRINHOS?|INVESTIMENTO)/;

const STANDALONE_COFRINHO_PATTERN = /\bCOFRINHOS?\b/;

const INVESTMENT_TRANSFER_PATTERNS = [
  new RegExp(`\\bAPLICACAO(?:\\s+EM)?\\b.*\\b${INVESTMENT_PRODUCT_PATTERN.source}\\b`),
  new RegExp(`\\b${INVESTMENT_PRODUCT_PATTERN.source}\\b.*\\b(?:APLICACAO|APORTE|RESGATE)\\b`),
  new RegExp(`\\bAPORTE\\b.*\\b${INVESTMENT_PRODUCT_PATTERN.source}\\b`),
  new RegExp(`\\bRESGATE\\b.*\\b(?:CDB|RDB|LCI|LCA|CRI|CRA|LC|TESOURO(?:\\s+DIRETO)?|FUNDO|POUPANCA|CAIXINHAS?|COFRINHOS?|APLICACAO|INVESTIMENTO)\\b`),
  /\b(?:APLICACAO\s+(?:FINANCEIRA|AUTOMATICA|PROGRAMADA)|RESGATE\s+(?:AUTOMATICO|PROGRAMADO|TOTAL|PARCIAL))\b/,
  /\b(?:COMPRA\s+DE\s+TITULO|TESOURO\s+DIRETO|GUARDAR\s+DINHEIRO|CAIXINHAS?(?:\s+NUBANK)?)\b/,
];

export type InvestmentTransferOptions = {
  accountType?: string | null;
  kind?: string | null;
};

/**
 * Identifica movimentações de aplicação, aporte ou resgate de investimentos,
 * preservando impostos/taxas (IOF, IRRF, taxa de administração) e rendimentos
 * para que não sejam tratados como transferências.
 */
export function isInvestmentTransferDescription(
  description: string,
  operationType?: string | null,
  options?: InvestmentTransferOptions,
): boolean {
  const folded = foldInvestmentText(description);
  if (TAX_OR_FEE_PATTERN.test(folded)) return false;
  if (EARNINGS_PATTERN.test(folded)) return false;
  if (operationType === "INVESTMENT_TRANSFER" || operationType === "INVESTMENT") return true;
  if (INVESTMENT_TRANSFER_PATTERNS.some((pattern) => pattern.test(folded))) return true;
  if (STANDALONE_COFRINHO_PATTERN.test(folded)) {
    // Evita marcar compras no cartão de crédito em estabelecimentos com "COFRINHO(S)" no nome.
    return !(options?.accountType === "CREDIT_CARD" && options?.kind !== "INCOME");
  }
  return false;
}
