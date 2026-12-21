const DESTINATION_LABELS: Record<string, string> = {
  "/orcamento": "Ver em Orçamento",
  "/painel": "Ver no Painel",
  "/contas": "Ver em Contas",
  "/contas-a-pagar": "Ver em Contas a pagar",
  "/metas": "Ver em Metas",
  "/recorrentes": "Ver em Recorrentes",
  "/insights": "Ver em Insights",
  "/configuracoes/integracao": "Ver em Integrações",
};

export function safeNotificationPath(value: string, origin: string) {
  try {
    const url = new URL(value, origin);
    if (url.origin === origin && value.startsWith("/") && !value.startsWith("//")) return `${url.pathname}${url.search}${url.hash}`;
  } catch { /* Invalid paths fall back to the inbox. */ }
  return "/notificacoes";
}

export function notificationDestinationLabel(actionUrl: string): string {
  const safePath = safeNotificationPath(actionUrl, "https://mutano.invalid");
  const pathname = safePath.split(/[?#]/, 1)[0];
  return DESTINATION_LABELS[pathname] ?? "Ver em Notificações";
}
