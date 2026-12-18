import { MAX_CENTS } from "@/lib/money";
import { normalizeDescription } from "@/server/categorization/normalize";

export const INGEST_RECONCILE_WINDOW_MS = 3 * 86_400_000;

export interface IngestReconcileCandidate {
  kind: "EXPENSE" | "INCOME";
  amountCents: number;
  date: Date;
  description: string;
  installmentNumber?: number | null;
  installmentTotal?: number | null;
}

export interface ExistingIngestRow {
  id: string;
  kind: "EXPENSE" | "INCOME";
  amountCents: number;
  date: Date;
  description: string;
  categoryId: string | null;
  nature: "FIXED" | "VARIABLE";
  isTransfer: boolean;
  externalId: string | null;
}

function significantTokens(normalizedKey: string): Set<string> {
  return new Set(
    normalizedKey
      .split(/\s+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2),
  );
}

export function descriptionsCompatible(candidateDesc: string, ingestDesc: string): boolean {
  const normA = normalizeDescription(candidateDesc).key;
  const normB = normalizeDescription(ingestDesc).key;
  if (!normA || !normB) return false;
  if (normA.includes(normB) || normB.includes(normA)) return true;

  const tokensA = significantTokens(normA);
  const tokensB = significantTokens(normB);
  for (const token of tokensA) {
    if (tokensB.has(token)) return true;
  }
  return false;
}

/**
 * Encontra um lançamento `ingest:%` pendente de conciliação na mesma conta que corresponda
 * a uma transação vinda do Pluggy (mesmo kind e amountCents, diferença <= 3 dias,
 * e descrição compatível ou único pendente na janela de ±3 dias).
 */
export function findMatchingIngestTransaction(
  candidate: IngestReconcileCandidate,
  ingestRows: readonly ExistingIngestRow[],
): ExistingIngestRow | null {
  const candidateTime = candidate.date.getTime();
  const windowMatches = ingestRows.filter((row) => {
    if (row.kind !== candidate.kind) return false;
    if (row.amountCents !== candidate.amountCents) return false;
    return Math.abs(candidateTime - row.date.getTime()) <= INGEST_RECONCILE_WINDOW_MS;
  });

  if (windowMatches.length > 0) {
    const descMatches = windowMatches.filter((row) =>
      descriptionsCompatible(candidate.description, row.description),
    );

    if (descMatches.length > 0) {
      return descMatches.reduce((best, current) => {
        const bestDiff = Math.abs(candidateTime - best.date.getTime());
        const currDiff = Math.abs(candidateTime - current.date.getTime());
        return currDiff < bestDiff ? current : best;
      });
    }

    if (windowMatches.length === 1) {
      return windowMatches[0]!;
    }

    return null;
  }

  if (
    candidate.installmentNumber === 1 &&
    candidate.installmentTotal != null &&
    Number.isInteger(candidate.installmentTotal) &&
    candidate.installmentTotal >= 2 &&
    candidate.installmentTotal <= 60
  ) {
    const expectedTotal = candidate.amountCents * candidate.installmentTotal;
    if (Number.isSafeInteger(expectedTotal) && expectedTotal <= MAX_CENTS) {
      const installmentMatches = ingestRows.filter((row) => {
        if (row.kind !== candidate.kind) return false;
        if (Math.abs(candidateTime - row.date.getTime()) > INGEST_RECONCILE_WINDOW_MS) return false;
        if (Math.abs(row.amountCents - expectedTotal) > candidate.installmentTotal!) return false;
        return descriptionsCompatible(candidate.description, row.description);
      });

      if (installmentMatches.length > 0) {
        return installmentMatches.reduce((best, current) => {
          const bestDiff = Math.abs(candidateTime - best.date.getTime());
          const currDiff = Math.abs(candidateTime - current.date.getTime());
          return currDiff < bestDiff ? current : best;
        });
      }
    }
  }

  return null;
}
