import { z } from "zod";
import { PluggyHttpError } from "./client";

export type SyncStage = "load" | "lock" | "credentials" | "auth" | "item" | "accounts" | "investments" | "bills" | "transactions" | "persist" | "finalize";

const OWN_CODE = /^PLUGGY_[A-Z_]{1,100}$/;
const EXECUTION_STATUSES = new Set(["CREATED", "PROCESSING", "SUCCESS", "PARTIAL_SUCCESS", "ERROR"]);

export function pluggyItemFailure(status: string, executionStatus: string | null): Error {
  const execution = executionStatus && EXECUTION_STATUSES.has(executionStatus) ? executionStatus : "UNKNOWN";
  return new Error(`PLUGGY_ITEM_${status}_${execution}`);
}

const sqlState = (value: unknown): string | null => {
  const code = value && typeof value === "object" ? (value as { code?: unknown }).code : null;
  return typeof code === "string" && /^[0-9A-Z]{5}$/.test(code) ? code : null;
};

/** Só códigos controlados: nunca a mensagem livre do erro, que pode carregar consulta, parâmetros ou resposta do provedor. */
export function describeSyncFailure(stage: SyncStage, error: unknown): { stage: SyncStage; code: string; field?: string } {
  if (error instanceof PluggyHttpError) return { stage, code: `PLUGGY_HTTP_${error.status}` };
  if (error instanceof z.ZodError) {
    // O caminho contém só índices e nomes de campos dos nossos schemas.
    return { stage, code: "INVALID_RESPONSE", field: error.issues[0]?.path.map(String).join(".").slice(0, 80) };
  }
  const name = error && typeof error === "object" ? (error as { name?: unknown }).name : null;
  if (name === "TimeoutError") return { stage, code: "TIMEOUT" };
  if (name === "AbortError") return { stage, code: "ABORTED" };
  if (error instanceof TypeError && error.message === "fetch failed") return { stage, code: "NETWORK" };
  const state = sqlState(error) ?? sqlState((error as { cause?: unknown } | null)?.cause);
  if (state) return { stage, code: `DB_${state}` };
  if (error instanceof Error && OWN_CODE.test(error.message)) return { stage, code: error.message };
  return { stage, code: "UNEXPECTED" };
}
