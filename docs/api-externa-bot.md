# API Externa para Bot Diário — Mutano Contas

API REST autenticada para um bot diário consultar a saúde financeira completa do usuário, com opção de despertar a sincronização Open Finance (Pluggy) sob demanda.

---

## 1. Autenticação e Segurança

Todas as rotas `/api/external/*` (exceto `POST /api/external/token`, que usa sessão logada do usuário) exigem o header:

```http
Authorization: Bearer <TOKEN>
```

Todas as respostas incluem:

```http
Cache-Control: private, no-store, max-age=0
Pragma: no-cache
X-Content-Type-Options: nosniff
```

### Modos de token suportados

1. **Token assinado por usuário (`mutano_v1.<payload_b64url>.<sig_b64url>`) — Recomendado:**
   - Assinado com HMAC-SHA256 usando `EXTERNAL_API_SECRET` (ou fallback `AUTH_SECRET`).
   - Validação em tempo constante (`crypto.timingSafeEqual`), checagem de expiração (`exp` opcional) e verificação de existência do `userId` na tabela `users`.
2. **Token estático de ambiente (`EXTERNAL_API_TOKEN`):**
   - Comparado em tempo constante (`crypto.timingSafeEqual`) com `process.env.EXTERNAL_API_TOKEN`.
   - O `userId` vem de `EXTERNAL_API_USER_ID` ou automaticamente do único usuário no banco (se houver apenas 1 registro em `users`; se houver 0 ou mais de 1, retorna `401`).

### Variáveis de ambiente (opcionais)

| Variável | Uso |
|---|---|
| `EXTERNAL_API_SECRET` | Segredo HMAC-SHA256 para tokens `mutano_v1.*` (fallback: `AUTH_SECRET`) |
| `AUTH_SECRET` | Segredo padrão do Auth.js (usado como fallback se `EXTERNAL_API_SECRET` não existir) |
| `EXTERNAL_API_TOKEN` | Token Bearer estático opcional |
| `EXTERNAL_API_USER_ID` | `userId` associado ao `EXTERNAL_API_TOKEN` |

### Como gerar ou renovar o token

**Via CLI (no servidor/local):**

```bash
npx tsx scripts/generate-bot-token.ts --user-id <USER_ID> --expires-days 90
```

*(Omitindo `--expires-days`, o token não expira automaticamente; recomenda-se definir expiração e rotacionar periodicamente.)*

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

## 2. Fluxo Diário Recomendado para o Bot

Para o resumo diário automático, faça **uma única chamada**:

```http
GET /api/external/summary?sync=1
```

1. O endpoint dispara o auto-sync Pluggy (`mode: "auto"`, respeitando o cooldown de 5 minutos por conexão).
2. Mesmo que alguma conexão seja pulada por cooldown ou falhe na Pluggy, o endpoint aplica fallback seguro e retorna os dados financeiros atuais + o status do sync no campo `sync`.
3. Todos os valores monetários vêm sempre em **centavos inteiros** (`*Cents`) acompanhados da versão formatada em BRL (`*Formatted`). Nunca há valores em `float`.

---

## 3. Endpoints

### `POST /api/external/sync`

Dispara a sincronização Open Finance (Pluggy) para todas as conexões do usuário autenticado.

**Exemplo `curl`:**

```bash
curl -s -X POST "https://mutanocontas.vercel.app/api/external/sync" \
  -H "Authorization: Bearer $MUTANO_BOT_TOKEN"
```

**Resposta `200 OK`:**

```json
{
  "ok": true,
  "synced": true,
  "connections": [
    {
      "connectionId": "conn_123",
      "label": "Nubank",
      "status": "SYNCED",
      "skipped": false,
      "imported": 4
    },
    {
      "connectionId": "conn_456",
      "label": "Itaú",
      "status": "SKIPPED",
      "skipped": true,
      "imported": 0,
      "error": "Aguarde pelo menos 5 minutos entre sincronizações."
    }
  ],
  "skippedCount": 1,
  "errorCount": 0,
  "syncedAt": "2026-12-09T12:00:00.000Z"
}
```

---

### `GET /api/external/summary`

Endpoint compilado principal para o bot diário.

**Query params:**
- `sync` (opcional): `1` ou `true` executa auto-sync Pluggy antes de ler os dados.

**Exemplo `curl`:**

```bash
curl -s "https://mutanocontas.vercel.app/api/external/summary?sync=1" \
  -H "Authorization: Bearer $MUTANO_BOT_TOKEN"
```

**Resposta `200 OK`:**

```json
{
  "generatedAt": "2026-12-09T12:00:00.000Z",
  "referenceMonth": "2026-12",
  "currency": "BRL",
  "sync": {
    "attempted": true,
    "synced": true,
    "skippedCount": 0,
    "errorCount": 0
  },
  "dataAge": {
    "present": true,
    "snapshotAt": "2026-12-09T11:59:50.000Z",
    "ageSeconds": 10,
    "label": "Dados do banco de 08:59 (09/12), há 10 s."
  },
  "accounts": {
    "items": [
      {
        "id": "acc_1",
        "name": "Conta Corrente",
        "type": "CHECKING",
        "institution": "Nubank",
        "isInvestment": false,
        "financeMode": "integracao",
        "balanceCents": 350000,
        "balanceFormatted": "R$ 3.500,00",
        "bankBalanceAt": "2026-12-09T11:59:50.000Z"
      }
    ],
    "availableCents": 350000,
    "availableFormatted": "R$ 3.500,00",
    "investmentsCents": 1200000,
    "investmentsFormatted": "R$ 12.000,00",
    "savedInGoalsCents": 500000,
    "savedInGoalsFormatted": "R$ 5.000,00",
    "debtBalanceCents": 0,
    "debtBalanceFormatted": "R$ 0,00",
    "totalNetWorthCents": 2050000,
    "totalNetWorthFormatted": "R$ 20.500,00",
    "totalIncomplete": false
  },
  "investments": {
    "items": [
      {
        "id": "acc_inv",
        "name": "Investimentos",
        "type": "INVESTMENT",
        "institution": "Nubank",
        "isInvestment": true,
        "financeMode": "integracao",
        "balanceCents": 1200000,
        "balanceFormatted": "R$ 12.000,00",
        "bankBalanceAt": "2026-12-09T11:59:50.000Z"
      }
    ],
    "totalInvestmentsCents": 1200000,
    "totalInvestmentsFormatted": "R$ 12.000,00"
  },
  "cards": {
    "items": [
      {
        "id": "card_1",
        "name": "Nubank Mastercard",
        "limitCents": 800000,
        "limitFormatted": "R$ 8.000,00",
        "currentInvoiceCents": 145000,
        "currentInvoiceFormatted": "R$ 1.450,00",
        "availableLimitCents": 655000,
        "availableLimitFormatted": "R$ 6.550,00",
        "closingDay": 15,
        "dueDay": 22,
        "invoiceRef": "2026-12",
        "upcomingInvoices": [],
        "recentPurchases": [
          {
            "description": "Supermercado",
            "amountCents": 12500,
            "amountFormatted": "R$ 125,00",
            "date": "2026-12-08"
          }
        ]
      }
    ],
    "totalInvoiceCents": 145000,
    "totalInvoiceFormatted": "R$ 1.450,00",
    "totalLimitCents": 800000,
    "totalLimitFormatted": "R$ 8.000,00",
    "totalAvailableLimitCents": 655000,
    "totalAvailableLimitFormatted": "R$ 6.550,00"
  },
  "movements": {
    "incomeCents": 900000,
    "incomeFormatted": "R$ 9.000,00",
    "expenseCents": 320000,
    "expenseFormatted": "R$ 3.200,00",
    "netCents": 580000,
    "netFormatted": "R$ 5.800,00",
    "fixedCents": 200000,
    "variableCents": 120000,
    "today": {
      "incomeCents": 0,
      "incomeFormatted": "R$ 0,00",
      "expenseCents": 4500,
      "expenseFormatted": "R$ 45,00",
      "netCents": -4500,
      "netFormatted": "-R$ 45,00",
      "hasMovements": true
    },
    "weekly": {
      "incomeCents": 0,
      "incomeFormatted": "R$ 0,00",
      "expenseCents": 85000,
      "expenseFormatted": "R$ 850,00",
      "netCents": -85000,
      "netFormatted": "-R$ 850,00",
      "hasMovements": true
    }
  },
  "estimates": {
    "projectedClosingBalanceCents": 240000,
    "projectedClosingBalanceFormatted": "R$ 2.400,00",
    "projectedExpenseCents": 660000,
    "projectedExpenseFormatted": "R$ 6.600,00",
    "forecastStatus": "positive",
    "savingsRatePct": 27,
    "daysRemaining": 22,
    "dailySafeToSpendCents": 9500,
    "dailySafeToSpendFormatted": "R$ 95,00",
    "dailyAllowanceCents": 14000,
    "dailyAllowanceFormatted": "R$ 140,00",
    "availableForRestOfMonthCents": 240000,
    "availableForRestOfMonthFormatted": "R$ 2.400,00",
    "dailyStatus": "ok",
    "upcomingBills": [
      {
        "id": "bill_1",
        "name": "Internet",
        "type": "INDIVIDUAL",
        "totalCents": 12000,
        "totalFormatted": "R$ 120,00",
        "dueDay": 15,
        "daysUntilDue": 6,
        "overdue": false
      }
    ],
    "budgets": {
      "totalLimitCents": 300000,
      "totalLimitFormatted": "R$ 3.000,00",
      "totalSpentCents": 180000,
      "totalSpentFormatted": "R$ 1.800,00",
      "overLimitCount": 0,
      "items": []
    },
    "goals": {
      "totalSavedCents": 500000,
      "totalSavedFormatted": "R$ 5.000,00",
      "emergencyFundSavedCents": 500000,
      "emergencyFundSavedFormatted": "R$ 5.000,00",
      "avgMonthlyCostCents": 450000,
      "avgMonthlyCostFormatted": "R$ 4.500,00",
      "items": []
    },
    "spendingForecast": {
      "dailyAvgCents": 11000,
      "dailyAvgFormatted": "R$ 110,00",
      "spentTodayCents": 4500,
      "spentTodayFormatted": "R$ 45,00",
      "committedCents": 120000,
      "committedFormatted": "R$ 1.200,00",
      "historyDays": 56,
      "insights": []
    }
  },
  "alerts": []
}
```

---

### `GET /api/external/accounts`

Retorna contas, investimentos, patrimônio líquido e idade do snapshot Open Finance.

```bash
curl -s "https://mutanocontas.vercel.app/api/external/accounts" \
  -H "Authorization: Bearer $MUTANO_BOT_TOKEN"
```

**Resposta `200 OK`:** `{ generatedAt, currency: "BRL", dataAge, accounts, investments }`.

---

### `GET /api/external/cards`

Retorna cartões, faturas atuais e próximas, limites e últimas compras.

```bash
curl -s "https://mutanocontas.vercel.app/api/external/cards" \
  -H "Authorization: Bearer $MUTANO_BOT_TOKEN"
```

**Resposta `200 OK`:** `{ generatedAt, currency: "BRL", dataAge, cards }`.

---

### `GET /api/external/estimates`

Retorna estimativas de fechamento, teto diário (`dailySafeToSpendCents`), contas a pagar, orçamentos, metas e insights de ritmo de gastos.

```bash
curl -s "https://mutanocontas.vercel.app/api/external/estimates" \
  -H "Authorization: Bearer $MUTANO_BOT_TOKEN"
```

**Resposta `200 OK`:** `{ generatedAt, referenceMonth, currency: "BRL", estimates }`.

---

## 4. Códigos de Erro

| Status | Corpo | Significado |
|---|---|---|
| `401` | `{ "error": "unauthorized" }` | Header ausente, token inválido/expirado ou usuário inexistente |
| `403` | `{ "error": "invalid_origin" }` | Origem cross-site em `POST /api/external/token` |
| `500` | `{ "error": "internal_error" }` | Erro interno sem exposição de detalhes ou segredos |
