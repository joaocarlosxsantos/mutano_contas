import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { openFinanceConnections } from "@/db/schema";
import { syncOpenFinanceForUser } from "@/server/open-finance/sync";

export interface ExternalSyncConnectionResult {
  connectionId: string;
  label: string | null;
  status: "SYNCED" | "SKIPPED" | "ERROR";
  skipped: boolean;
  imported: number;
  error?: string;
}

export interface ExternalSyncResponse {
  ok: true;
  synced: boolean;
  connections: ExternalSyncConnectionResult[];
  skippedCount: number;
  errorCount: number;
  syncedAt: string;
}

export interface SummarySyncInfo {
  attempted: boolean;
  synced: boolean;
  skippedCount?: number;
  errorCount?: number;
  error?: string;
}

/**
 * Executa auto-sync Pluggy para todas as conexões do usuário, respeitando cooldown (5 min)
 * e restrições de perfil, sem vazar credenciais ou detalhes sensíveis.
 */
export async function syncUserOpenFinance(userId: string): Promise<ExternalSyncResponse> {
  const rows = await db
    .select({
      id: openFinanceConnections.id,
      label: openFinanceConnections.label,
    })
    .from(openFinanceConnections)
    .where(eq(openFinanceConnections.userId, userId))
    .orderBy(asc(openFinanceConnections.createdAt));

  const connections: ExternalSyncConnectionResult[] = [];
  let skippedCount = 0;
  let errorCount = 0;

  for (const conn of rows) {
    try {
      const result = await syncOpenFinanceForUser(userId, conn.id, "auto", {
        revalidate: () => {},
      });

      if (result && "ok" in result && result.ok) {
        connections.push({
          connectionId: conn.id,
          label: conn.label ?? null,
          status: "SYNCED",
          skipped: false,
          imported: Number(result.imported ?? 0),
          ...(result.error ? { error: result.error } : {}),
        });
      } else if (result && "skipped" in result && result.skipped) {
        skippedCount += 1;
        connections.push({
          connectionId: conn.id,
          label: conn.label ?? null,
          status: "SKIPPED",
          skipped: true,
          imported: 0,
          ...(result.error ? { error: result.error } : {}),
        });
      } else {
        errorCount += 1;
        connections.push({
          connectionId: conn.id,
          label: conn.label ?? null,
          status: "ERROR",
          skipped: false,
          imported: 0,
          error: (result && "error" in result && typeof result.error === "string" ? result.error : null)
            ?? "Falha ao sincronizar conexão.",
        });
      }
    } catch {
      errorCount += 1;
      connections.push({
        connectionId: conn.id,
        label: conn.label ?? null,
        status: "ERROR",
        skipped: false,
        imported: 0,
        error: "Não foi possível concluir a sincronização desta conexão.",
      });
    }
  }

  return {
    ok: true,
    synced: connections.some((c) => c.status === "SYNCED"),
    connections,
    skippedCount,
    errorCount,
    syncedAt: new Date().toISOString(),
  };
}

/**
 * Tenta sincronizar Open Finance antes de montar o resumo diário, com fallback seguro.
 */
export async function tryAutoSyncForSummary(userId: string): Promise<SummarySyncInfo> {
  try {
    const res = await syncUserOpenFinance(userId);
    const firstError = res.connections.find((c) => c.status === "ERROR")?.error;
    return {
      attempted: true,
      synced: res.synced,
      skippedCount: res.skippedCount,
      errorCount: res.errorCount,
      ...(firstError ? { error: firstError } : {}),
    };
  } catch {
    return {
      attempted: true,
      synced: false,
      error: "Não foi possível sincronizar Open Finance.",
    };
  }
}
