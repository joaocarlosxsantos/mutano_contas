# Servidor MCP Externo para Bot — Mutano Contas

Servidor **Model Context Protocol (MCP)** via **Streamable HTTP** (`JSON-RPC 2.0`) autenticado em `/api/mcp`, substituindo as rotas REST antigas (`/api/external/{sync,summary,accounts,cards,estimates}`).

---

## 1. Autenticação e Geração de Token

Todas as requisições para `/api/mcp` (`POST`, `GET` e `DELETE`) exigem:

```http
Authorization: Bearer <TOKEN>
```

Requisições sem token ou com token inválido retornam `401 Unauthorized` em formato JSON-RPC 2.0:

```json
{
  "jsonrpc": "2.0",
  "error": { "code": -32001, "message": "Unauthorized" },
  "id": null
}
```

Todas as respostas incluem:

```http
Cache-Control: private, no-store, max-age=0
Pragma: no-cache
Content-Type: application/json
X-Content-Type-Options: nosniff
```

### Modos de token suportados

1. **Token assinado por usuário (`mutano_v1.<payload_b64url>.<sig_b64url>`) — Recomendado:**
   - Assinado com HMAC-SHA256 usando `EXTERNAL_API_SECRET` (ou fallback `AUTH_SECRET`).
   - Validação em tempo constante (`crypto.timingSafeEqual`), checagem de expiração (`exp` opcional) e verificação do `userId` na tabela `users`.
2. **Token estático de ambiente (`EXTERNAL_API_TOKEN`):**
   - Comparado em tempo constante com `process.env.EXTERNAL_API_TOKEN`.
   - O `userId` vem de `EXTERNAL_API_USER_ID` ou do único usuário em `users`.

### Como gerar ou renovar o token

**Via CLI (local/servidor):**

```bash
npx tsx scripts/generate-bot-token.ts --user-id <USER_ID> --expires-days 90
```

**Via rota autenticada (usuário logado no app):**

```bash
curl -X POST "https://mutanocontas.vercel.app/api/external/token" \
  -H "Content-Type: application/json" \
  -H "Cookie: <SESSION_COOKIE>" \
  -d '{"expiresInDays": 90}'
```

Resposta (`200 OK`):

```json
{
  "token": "mutano_v1.eyJ1aWQiOiIuLi4ifQ.signature",
  "tokenType": "Bearer",
  "expiresAt": "2027-03-09T12:00:00.000Z"
}
```

---

## 2. Configuração JSON do Cliente MCP

Configuração pronta para clientes compatíveis com Streamable HTTP:

```json
{
  "mcpServers": {
    "mutano-contas": {
      "transport": "streamable-http",
      "url": "https://mutanocontas.vercel.app/api/mcp",
      "headers": {
        "Authorization": "Bearer ${MUTANO_BOT_TOKEN}"
      }
    }
  }
}
```

---

## 3. Transporte e Ciclo de Sessão (`/api/mcp`)

- `POST /api/mcp`: recebe mensagens JSON-RPC 2.0.
  - `initialize`: retorna `protocolVersion: "2025-03-26"`, `capabilities` (`tools`, `resources`, `prompts`) e `serverInfo: { name: "mutano-contas-mcp", version: "1.0.0" }`.
  - `notifications/initialized` (ou qualquer notificação sem `id`): retorna HTTP `202 Accepted` sem corpo.
  - `ping`: retorna `{}`.
- `GET /api/mcp`:
  - Autenticado, retorna metadados `{ name, version, protocolVersion, transport: "streamable-http", capabilities }`.
  - Se `Accept: text/event-stream` for enviado, retorna `405 Method Not Allowed` (`Allow: POST, DELETE`).
- `DELETE /api/mcp`:
  - Autenticado, retorna `200 { "ok": true }`.

---

## 4. Tools (`tools/list` e `tools/call`)

Todas as tools retornam:

```json
{
  "content": [{ "type": "text", "text": "<JSON stringificado>" }],
  "structuredContent": { ... },
  "isError": false
}
```

Todos os valores monetários são retornados em **centavos inteiros** (`*Cents`) acompanhados da versão formatada em BRL (`*Formatted`).

| Tool | Parâmetros | Descrição |
|---|---|---|
| `sync_open_finance` | `{}` | Dispara `syncOpenFinanceForUser` em modo `"auto"` para todas as conexões do usuário (respeita cooldown de 5 min). |
| `get_financial_summary` | `{ sync?: boolean }` | Retorna o compilado completo (`sync`, `dataAge`, `accounts`, `investments`, `cards`, `movements`, `estimates`, `alerts`). Se `sync: true`, executa auto-sync Pluggy antes com fallback seguro. |
| `get_accounts` | `{}` | Contas, saldos em centavos (`*Cents`), investimentos e patrimônio líquido. |
| `get_credit_cards` | `{}` | Cartões de crédito, limites, faturas atuais e próximas, fechamento/vencimento e compras recentes. |
| `get_estimates` | `{}` | Previsão de fechamento do mês, `dailySafeToSpendCents`, contas a pagar próximas/vencidas, orçamentos, metas e ritmo de gastos. |
| `get_recent_transactions` | `{ limit?: number, type?: "INCOME" \| "EXPENSE" \| "TRANSFER" }` | Lista lançamentos recentes do usuário (`limit` de `1` a `50`, padrão `20`), estritamente escopado por `userId`. |

### Exemplo JSON-RPC (`tools/call`)

```bash
curl -s -X POST "https://mutanocontas.vercel.app/api/mcp" \
  -H "Authorization: Bearer $MUTANO_BOT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "tools/call",
    "params": {
      "name": "get_financial_summary",
      "arguments": { "sync": true }
    }
  }'
```

### Retornos resumidos por Tool

- `sync_open_finance`: `{ ok, synced, connections: [{ connectionId, label, status, skipped, imported, error? }], skippedCount, errorCount, syncedAt }`
- `get_financial_summary`: `{ generatedAt, referenceMonth, currency: "BRL", sync, dataAge, accounts, investments, cards, movements, estimates, alerts }`
- `get_accounts`: `{ accounts: { items, availableCents, investmentsCents, savedInGoalsCents, debtBalanceCents, totalNetWorthCents, totalIncomplete }, investments: { items, totalInvestmentsCents } }`
- `get_credit_cards`: `{ items: [{ id, name, limitCents, currentInvoiceCents, availableLimitCents, closingDay, dueDay, invoiceRef, upcomingInvoices, recentPurchases }], totalInvoiceCents, totalLimitCents, totalAvailableLimitCents }`
- `get_estimates`: `{ projectedClosingBalanceCents, projectedExpenseCents, forecastStatus, savingsRatePct, daysRemaining, dailySafeToSpendCents, dailyAllowanceCents, availableForRestOfMonthCents, dailyStatus, upcomingBills, budgets, goals, spendingForecast }`
- `get_recent_transactions`: `{ items: [{ id, date, description, amountCents, amountFormatted, type, kind, nature, accountId, accountName, categoryId, categoryName, origin, isTransfer, isCardPayment, installmentNumber, installmentTotal, invoiceRef }], count, limit, filterType }`

---

## 5. Resources (`resources/list` e `resources/read`)

| URI | MIME Type | Conteúdo |
|---|---|---|
| `mutano://financial/summary` | `application/json` | Resumo financeiro completo (`sync: false`) |
| `mutano://financial/accounts` | `application/json` | Contas, investimentos e patrimônio líquido |
| `mutano://financial/cards` | `application/json` | Cartões de crédito e faturas |
| `mutano://financial/estimates` | `application/json` | Estimativas, gasto seguro diário, contas, orçamentos e metas |

### Exemplo JSON-RPC (`resources/read`)

```json
{
  "jsonrpc": "2.0",
  "id": 2,
  "method": "resources/read",
  "params": {
    "uri": "mutano://financial/estimates"
  }
}
```

---

## 6. Prompts (`prompts/list` e `prompts/get`)

- `daily_financial_briefing`: gera instrução pronta em português para o bot/LLM chamar `get_financial_summary` com `{ "sync": true }`, opcionalmente consultar `get_recent_transactions`, e resumir saldo disponível, gasto seguro diário, previsão de fechamento, faturas, contas a pagar e alertas.

### Exemplo JSON-RPC (`prompts/get`)

```json
{
  "jsonrpc": "2.0",
  "id": 3,
  "method": "prompts/get",
  "params": {
    "name": "daily_financial_briefing"
  }
}
```
