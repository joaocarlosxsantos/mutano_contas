export type ConnectionId = "open-finance" | "apple-pay" | "telegram" | "mcp";
/** null = sem estado confiável no banco: o card mostra só o link. */
export type ConnectionState = "active" | "pending" | null;

type OpenFinanceConnection = { status: string; lastErrorCode: string | null };

const BROKEN_STATUSES = new Set(["ERROR", "LOGIN_ERROR", "OUTDATED", "WAITING_USER_INPUT"]);

export function isOpenFinanceActive(credentialConfigured: boolean, connections: OpenFinanceConnection[]) {
  return credentialConfigured && connections.some((c) => !c.lastErrorCode && !BROKEN_STATUSES.has(c.status));
}

export function connectionStatuses(input: {
  canIntegrate: boolean;
  credentialConfigured: boolean;
  connections: OpenFinanceConnection[];
  telegramLinked: boolean;
}): { id: ConnectionId; state: ConnectionState }[] {
  const openFinance: ConnectionState = isOpenFinanceActive(input.credentialConfigured, input.connections)
    ? "active"
    : "pending";
  return [
    // Sem a capability "integration" o card de Open Finance não é renderizado.
    ...(input.canIntegrate ? [{ id: "open-finance" as const, state: openFinance }] : []),
    // Apple Pay: a sincronização Pluggy sobrescreve a marca "ingest:". MCP: tokens não são armazenados.
    { id: "apple-pay", state: null },
    { id: "telegram", state: input.telegramLinked ? "active" : "pending" },
    { id: "mcp", state: null },
  ];
}
