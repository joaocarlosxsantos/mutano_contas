# Plano de Notificações Unificadas do App PWA — Mutano Contas

> **Status:** Proposta de Arquitetura & Especificação Técnica  
> **Data:** 12/11/2026  
> **Escopo:** Caixa de notificações in-app (sino), Web Push nativo (PWA iOS/Android) e despacho unificado integrando com o Bot Telegram existente.  
> **Diretrizes de Governança:** Documento de planejamento. Nenhuma alteração em código de produção e nenhuma migration aplicada neste estágio.

---

## 1. Mapeamento Atual: Notificações e Crons no Telegram

Atualmente, todas as notificações automáticas e proativas do sistema são despachadas exclusivamente pelo canal Telegram (`src/server/telegram/`). Usuários que não possuem conta vinculada ao bot (`telegram_links`) ou não ativaram o opt-in (`telegram_preferences`) não recebem nenhum alerta do sistema.

### 1.1. Agendamentos no Vercel Cron (`vercel.json`)

| Rota do Cron | Schedule UTC | Horário Brasília (BRT) | Arquivo Fonte | Frequência |
| :--- | :--- | :--- | :--- | :--- |
| `/api/cron/daily-summary` | `0 11 * * *` | **08:00 BRT** | `src/app/api/cron/daily-summary/route.ts` | Diário |
| `/api/cron/insights` | `0 17 * * *` e `0 23 * * *` | **14:00 e 20:00 em São Paulo** | `src/app/api/cron/insights/route.ts` | Diário |
| `/api/cron/insights` | `0 17 * * *` | **14:00 BRT** | `src/app/api/cron/insights/route.ts` | Diário (Tarde) |
| `/api/cron/insights` | `0 23 * * *` | **20:00 BRT** | `src/app/api/cron/insights/route.ts` | Diário (Noite) |
| `/api/cron/insights/monthly` | `10 11 1 * *` | **08:10 em São Paulo** | `src/app/api/cron/insights/monthly/route.ts` | Mensal (Dia 1) |

---

### 1.2. Mapeamento por Tipo de Notificação, Gatilho e Conteúdo

#### A. Resumo Diário / Semanal Consolidado (`/api/cron/daily-summary`)
- **Gatilho:** Executado às 08:00 BRT (`dailySummaryWindow`). Se for segunda-feira, compõe o Resumo Semanal (últimos 7 dias); nos demais dias, compõe o Resumo Diário (D-1).
- **Destinatários:** Usuários com `telegram_links` ativo, `telegram_preferences.enabled = true`, janela `8` em `hours`, e `telegram_preferences.summary = true`.
- **Conteúdo / Formato:**
  1. **Cabeçalho:** `🌅 Mutano Contas — Resumo do Dia (DD/MM)` ou `Resumo Semanal`.
  2. **Conta:** Saldo total disponível, investimentos, patrimônio líquido e entradas/saídas de D-1 (ou 7 dias).
  3. **Cartão:** Nome de até 5 cartões, fatura atual, limite utilizado/disponível e dia de vencimento.
  4. **Insights do Dia:** Até 3 insights prioritários combinados (contas a vencer, faturas próximas, orçamento estourado).
- **Idempotência:** Reserva atômica via `telegramDeliveries` com `windowKey` formato `YYYY-MM-DD:08`.

#### B. Alertas Proativos de 1 Linha (`/api/cron/insights` via `proactive-copy.ts`)
Executados nas janelas selecionadas pelo usuário (08:00, 14:00 ou 20:00 BRT), contendo no máximo 3 linhas por disparo com ação recomendada:
1. **Problema de Sincronização Open Finance:**
   - *Gatilho:* `data.syncProblem = true` (item Pluggy com erro de execução ou consentimento revogado).
   - *Texto:* `Sincronização com problema. Confira Conexões no app.`
2. **Contas a Pagar (`dueBills`):**
   - *Gatilho:* Contas pendentes não pagas com vencimento hoje (`diffDays === 0`) ou amanhã (`diffDays === 1`).
   - *Texto:* `Conta vence hoje: Aluguel, R$ 1.500,00. Veja no app.`
3. **Fatura de Cartão de Crédito (`cardInvoice`):**
   - *Gatilho:* Fechamento de fatura hoje ou amanhã; vencimento em 3 dias, amanhã ou hoje.
   - *Texto:* `Fatura Nubank fecha amanhã. Veja /cartao.` ou `Fatura Itaú vence em 3 dias: R$ 850,00. Veja /cartao.`
4. **Saldo Previsto Negativo / Saldo Zerado (`negativeForecast`):**
   - *Gatilho:* Saldo disponível em conta corrente <= R$ 0,00 ou projeção matemática para o fim do mês com saldo negativo (`forecast.balanceCents < 0`).
   - *Texto:* `Saldo disponível negativo: -R$ 45,00. Confira /saldo.` ou `Saldo previsto negativo: -R$ 320,00. Confira /previsao.`
5. **Gastos Atípicos & Assinaturas (`spending`):**
   - *Gatilho:* Categoria com gasto no dia > 150% da média diária dos últimos 30 dias (mínimo R$ 10 de desvio e 5 transações históricas); aumento de preço detectado em assinatura recorrente.
   - *Texto:* `Gasto acima do usual em Alimentação: R$ 180,00. Veja /relatorio.` ou `Assinatura Netflix subiu para R$ 59,90. Confira /assinaturas.`
6. **Orçamento em Alerta ou Estourado (`budget`):**
   - *Gatilho:* Despesa da categoria >= 80% do teto mensal (alerta) ou >= 100% (estourou).
   - *Texto:* `Orçamento em alerta: Transporte, 84%. Confira no app.` ou `Orçamento estourou: Lazer, 112%. Confira no app.`

#### C. Relatório Mensal Consolidado (`/api/cron/insights/monthly`)
- **Gatilho:** Dia 1 de cada mês às 08:00 BRT (`monthlyWindow`).
- **Destinatários:** Usuários com Telegram vinculado e `telegram_preferences.summary = true`.
- **Conteúdo:** Balanço do mês anterior com total de receitas, despesas, taxa de poupança líquida e principais categorias de consumo.
- **Idempotência:** `windowKey` no formato `YYYY-MM:01`.

---

## 2. Proposta de Arquitetura: Notificações Unificadas

```mermaid
flowchart TD
    subgraph Triggers["Gatilhos do Sistema"]
        CronDaily["Cron: Resumo Diário (08h)"]
        CronInsights["Cron: Insights (08h, 14h, 20h)"]
        CronMonthly["Cron: Fechamento Mensal (Dia 1)"]
        AppEvents["Eventos de Aplicação (Sync Open Finance, Lançamento Crítico)"]
    end

    subgraph Core["Camada Central de Despacho"]
        Dispatcher["NotificationDispatcher<br/>(Serviço Único / Transacional)"]
        Dedupe["Deduplicação & Idempotência<br/>(delivery_keys / cooldown)"]
        Prefs["Validador de Preferências<br/>(Canais ativos, Horários de Silêncio)"]
    end

    subgraph Channels["Canais de Transporte"]
        ChannelApp["Canal In-App<br/>(Tabela notifications)"]
        ChannelPush["Canal Web Push (PWA)<br/>(Apple APNs / Google FCM)"]
        ChannelTelegram["Canal Telegram<br/>(Bot Telegram API)"]
    end

    subgraph Frontend["Experiência do Usuário (PWA / Web)"]
        AppUI["Sino no Header + Contador + Dropdown / Página /notificacoes"]
        DevicePush["Push Nativo na Tela Bloqueada / Central iOS & Android"]
        TelegramChat["Chat Privado Telegram"]
    end

    Triggers --> Dispatcher
    Dispatcher --> Dedupe
    Dedupe --> Prefs
    Prefs --> ChannelApp
    Prefs --> ChannelPush
    Prefs --> ChannelTelegram

    ChannelApp --> AppUI
    ChannelPush --> DevicePush
    ChannelTelegram --> TelegramChat
```

---

### 2.1. Caixa de Notificações no App (In-App)

1. **Indicador Visual no Header (`AppHeader` / TopBar):**
   - Ícone de sino (`Bell` do `lucide-react`) posicionado ao lado do menu do usuário.
   - **Badge de Não Lidas:** Badge arredondada na cor de acento do app (`bg-[var(--acento)] text-[var(--on-acento)]`) exibindo a contagem de mensagens pendentes (ex: `1`, `3`, `9+`). Quando zero, o badge é ocultado.
   - Efeito visual sutil de pulso ao carregar com novas mensagens.

2. **Painel Flutuante & Navegação Mobile:**
   - **Desktop / Tablet:** Ao clicar no sino, abre um Popover/Dropdown acessível com as últimas 10 notificações, botão rápido "Marcar todas como lidas" e link no rodapé "Ver todas as notificações".
   - **Mobile PWA:** Abre um Sheet inferior (gaveta) nativo, com altura responsiva, evitando transições bruscas e respeitando safe-areas do iPhone.
   - **Página Dedicada (`/notificacoes`):**
     - Aba de filtros: **Todas** | **Não Lidas** | **Alertas Críticos**.
     - Lista paginada ou virtualizada com paginação limpa.
     - Indicador claro de leitura: bolinha azul/verde para não lidas e contraste suave para lidas.

3. **Interações do Usuário:**
   - **Toque/Clique no Item:** Marca a notificação como lida imediatamente via Server Action ou API (`readAt = now()`) e navega para a URL da ação (`actionUrl`), ex: `/contas-a-pagar`, `/cartoes`, `/orcamento`, `/conexoes`.
   - **Marcar Todas como Lidas:** Ação única em um clique que atualiza todas as notificações não lidas do usuário logado.
   - **Dispensar / Limpar:** Opção de arquivar notificação individual ou limpar notificações antigas lidas há mais de 30 dias.

---

### 2.2. Web Push Nativo no PWA (iOS 16.4+ e Android)

A infraestrutura base já foi validada e publicada em produção:
- Dependência `web-push@4.0.0` instalada e pinada.
- Chaves VAPID configuradas na Vercel (`NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` sensível, `VAPID_SUBJECT="mailto:suporte@mutano.app"`).
- Service Worker (`public/sw.js`) ativo com listeners `push` e `notificationclick`.
- Rota de teste operacional em `/configuracoes/teste-push`.

**Evolução necessária para produção:**
1. **Multi-device Subscription Store:**
   - Persistir as inscrições na tabela `push_subscriptions`.
   - Um usuário pode ter múltiplos dispositivos (ex: iPhone pessoal, iPad, notebook com Chrome). Todos os dispositivos válidos do usuário recebem o disparo em lote via `Promise.allSettled`.
2. **Ciclo de Vida no Service Worker (`public/sw.js`):**
   - Garantir sempre `userVisibleOnly: true` (exigência estrita do iOS Safari; push silencioso é bloqueado pela Apple).
   - Payload enriquecido contendo:
     ```json
     {
       "title": "Conta vence hoje",
       "body": "Aluguel (R$ 1.500,00) vence hoje. Toque para conferir.",
       "icon": "/icon-192.png",
       "badge": "/icon.svg",
       "tag": "bill-due-12345",
       "data": { "url": "/contas-a-pagar", "notificationId": "notif_abc" }
     }
     ```
   - Ao tocar na notificação (`notificationclick`):
     - Foca na aba existente do PWA caso já esteja aberta, ou abre nova janela diretamente na rota `/contas-a-pagar`.
     - Dispara em segundo plano a marcação da notificação como lida.

---

### 2.3. Dispatcher Central Único (`NotificationDispatcher`)

Para evitar duplicação de regras de negócio em crons, rotas e componentes, todo e qualquer evento de notificação deve passar por um despachante centralizado no servidor:

```typescript
// Assinatura do Despachante Central
interface NotificationPayload {
  userId: string;
  category: "BILLS" | "CARDS" | "BUDGET" | "FORECAST" | "SYNC" | "GOALS" | "SUMMARY";
  type: string;                    // ex: "DUE_BILL_TODAY", "BUDGET_WARNING_80"
  title: string;                   // Título limpo e conciso
  body: string;                    // Descrição curta (1 a 2 linhas)
  actionUrl: string;               // Rota interna (ex: "/contas-a-pagar")
  priority?: "LOW" | "NORMAL" | "HIGH";
  metadata?: Record<string, unknown>;
  dedupeKey?: string;              // Chave de deduplicação idempotente
}

interface DispatchResult {
  inApp: boolean;
  push: { sent: number; failed: number; cleaned: number };
  telegram: boolean;
}
```

#### Responsabilidades do Dispatcher:
1. **Deduplicação / Idempotência:**
   - Se fornecida uma `dedupeKey` (ou calculada a partir de `userId + type + targetId + date`), verifica se o alerta já foi emitido no ciclo de vida (ex: não avisar a mesma conta a pagar duas vezes no mesmo dia).
2. **Validação de Preferências e Canais:**
   - Consulta as preferências unificadas do usuário.
   - Aplica **Horário de Silêncio (Quiet Hours)**: notificações push e telegram são suprimidas ou agendadas para o próximo horário ativo, mas a notificação `in_app` é sempre registrada silenciosamente.
3. **Despacho Paralelo e Isolado:**
   - **Canal In-App:** `INSERT INTO notifications (...)`. Rápido, local, 100% transacional.
   - **Canal Push:** Consulta `push_subscriptions` do usuário e envia via `web-push`. Trata status HTTP 410/404 removendo inscrições mortas.
   - **Canal Telegram:** Se o canal estiver ativo e o usuário possuir `telegram_links`, envia mensagem formatada via bot.
   - **Tolerância a Falhas:** Falhas de rede em gateways externos (Apple, Google, Telegram) **jamais** falham a transação principal e não impedem a persistência do aviso na caixa in-app.

---

## 3. Catálogo de Notificações Automáticas Úteis

Abaixo está o catálogo priorizado de notificações automáticas para o app financeiro, com regras e gatilhos verificáveis:

| Categoria | Evento / Gatilho | Condição Determinística | Mensagem Sugerida | Ação (Deep Link) |
| :--- | :--- | :--- | :--- | :--- |
| **Contas a Pagar** | Conta vencendo em 3 dias | `diffDays === 3` e status pendente | "Conta a vencer em 3 dias: [Nome] (R$ X). Planeje seu saldo." | `/contas-a-pagar` |
| **Contas a Pagar** | Conta vencendo hoje | `diffDays === 0` e status pendente | "Conta vence hoje: [Nome] (R$ X). Não se esqueça de pagar." | `/contas-a-pagar` |
| **Contas a Pagar** | Conta atrasada (D+1) | `diffDays < 0` e status pendente | "Atenção: [Nome] (R$ X) venceu ontem e ainda não foi baixada." | `/contas-a-pagar` |
| **Cartão de Crédito** | Fechamento da Fatura | Dia do `closingDay` do cartão | "Fatura do [Cartão] fechou em R$ X. Confira o valor consolidado." | `/contas` |
| **Cartão de Crédito** | Vencimento da Fatura | 3 dias antes (`diffDays === 3`) ou hoje (`0`) | "Fatura do [Cartão] vence hoje: R$ X." | `/contas` |
| **Cartão de Crédito** | Limite próximo do teto | Limite disponível < 10% do limite total | "Atenção: você usou mais de 90% do limite do [Cartão]." | `/contas` |
| **Orçamento** | Alerta preventivo (80%) | Despesa categoria >= 80% e < 100% do teto | "Orçamento em atenção: [Categoria] atingiu 80% do limite mensal." | `/orcamento` |
| **Orçamento** | Estouro de teto (100%) | Despesa categoria >= 100% do teto | "Orçamento estourado: [Categoria] ultrapassou o teto definido." | `/orcamento` |
| **Saldo & Caixa** | Saldo baixo em conta | Saldo disponível < R$ 100,00 | "Saldo em conta baixo: R$ X disponíveis no [Banco]." | `/contas` |
| **Saldo & Caixa** | Risco de cheque especial | Saldo disponível < soma das contas dos próx. 3 dias | "Risco de saldo negativo: contas dos próximos dias superam o saldo." | `/painel` |
| **Open Finance** | Falha de sincronização | Pluggy Item com status `LOGIN_ERROR` ou falha | "Conexão bancária com [Banco] requer reautenticação." | `/configuracoes/integracao` |
| **Open Finance** | Consentimento expirando | 7 dias antes do vencimento do consentimento | "Sua conexão Open Finance com [Banco] expira em 7 dias." | `/configuracoes/integracao` |
| **Metas Financeiras** | Aporte pendente no mês | Dia 20 do mês sem aporte registrado na meta | "Meta [Nome]: você ainda não fez o aporte planejado deste mês." | `/metas` |
| **Metas Financeiras** | Meta alcançada (100%) | Saldo acumulado >= valor alvo da meta | "🎉 Parabéns! Você atingiu 100% da meta [Nome]!" | `/metas` |
| **Assinaturas** | Aumento de mensalidade | Mensalidade detectada com valor superior ao histórico | "Assinatura de [Serviço] aumentou de R$ X para R$ Y." | `/recorrentes` |
| **Resumos** | Resumo diário matinal | Diariamente às 08:00 BRT | "Resumo do dia: R$ X de saldo disponível · Y contas hoje." | `/painel` |
| **Resumos** | Fechamento semanal | Toda segunda-feira às 08:00 BRT | "Resumo semanal: balanço dos últimos 7 dias pronto." | `/painel` |

---

## 4. Estrutura de Banco de Dados e Migrations

Para suportar o sistema unificado, são propostas **3 novas tabelas** (ou evolução controlada de tabelas existentes), de forma 100% aditiva, sem quebra de compatibilidade com o bot Telegram.

### 4.1. Definição do Schema Drizzle (`src/db/schema.ts`)

```typescript
import { boolean, index, integer, jsonb, pgTable, text, timestamp, unique, varchar } from "drizzle-orm/pg-core";
import { users } from "./schema"; // Tabela de usuários existente

/**
 * 1. Inscrições de Web Push por dispositivo (multi-device)
 */
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: varchar("id", { length: 32 }).primaryKey().$defaultFn(createId),
    userId: varchar("user_id", { length: 32 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    userAgent: text("user_agent"), // ex: "Safari / iOS 17 (iPhone)"
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("push_subscriptions_endpoint_key").on(t.endpoint),
    index("push_subscriptions_user_idx").on(t.userId),
  ]
);

/**
 * 2. Caixa de notificações in-app do usuário
 */
export const inAppNotifications = pgTable(
  "in_app_notifications",
  {
    id: varchar("id", { length: 32 }).primaryKey().$defaultFn(createId),
    userId: varchar("user_id", { length: 32 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    category: varchar("category", { length: 32 }).notNull(), // BILLS, BUDGET, FORECAST, etc.
    type: varchar("type", { length: 64 }).notNull(),         // DUE_BILL, BUDGET_80, etc.
    title: varchar("title", { length: 150 }).notNull(),
    body: text("body").notNull(),
    actionUrl: text("action_url"),                           // ex: "/contas-a-pagar"
    metadata: jsonb("metadata"),                             // Dados ricos complementares
    readAt: timestamp("read_at", { withTimezone: true }),    // NULL = não lida
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("in_app_notif_user_unread_idx").on(t.userId, t.readAt, t.createdAt),
    index("in_app_notif_user_category_idx").on(t.userId, t.category),
  ]
);

/**
 * 3. Preferências unificadas de canais e categorias de notificação
 */
export const userNotificationPreferences = pgTable(
  "user_notification_preferences",
  {
    userId: varchar("user_id", { length: 32 })
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    
    // Canais Habilitados
    channelInApp: boolean("channel_in_app").notNull().default(true),
    channelPush: boolean("channel_push").notNull().default(true),
    channelTelegram: boolean("channel_telegram").notNull().default(true),

    // Categorias Habilitadas
    dueBills: boolean("due_bills").notNull().default(true),
    budget: boolean("budget").notNull().default(true),
    cardInvoice: boolean("card_invoice").notNull().default(true),
    negativeForecast: boolean("negative_forecast").notNull().default(true),
    spending: boolean("spending").notNull().default(true),
    summary: boolean("summary").notNull().default(true),
    syncAlerts: boolean("sync_alerts").notNull().default(true),

    // Horários de Silêncio e Discrição
    quietHoursEnabled: boolean("quiet_hours_enabled").notNull().default(true),
    quietStartHour: integer("quiet_start_hour").notNull().default(22), // 22:00
    quietEndHour: integer("quiet_end_hour").notNull().default(8),      // 08:00
    discretePushMode: boolean("discrete_push_mode").notNull().default(false), // Oculta valores na tela de bloqueio

    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  }
);
```

---

## 5. Análise de Riscos de Segurança e Mitigações

| Vetor de Risco | Impacto Potencial | Estratégia de Mitigação |
| :--- | :--- | :--- |
| **Vazamento de Dados na Tela de Bloqueio (Lock Screen Exposure)** | Notificações push em celulares bloqueados podem exibir valores bancários para terceiros não autorizados. | Implementar flag de preferência **"Modo Discreto"** (`discretePushMode`). No modo discreto, os valores exatos são ocultados (ex: *"Sua fatura fecha amanhã. Abra o app para conferir."* em vez de *"Fatura de R$ 4.250 fecha amanhã"*). |
| **Inscrições Órfãs / Acúmulo de Endpoints Mortos** | O usuário desinstala o PWA, limpa o Safari ou revoga permissões no iOS. Tentativas contínuas de envio desperdiçam CPU, atrasam lotes e sobrecarregam a função. | **Limpeza Atômica de 410/404**: Se o gateway da Apple/Google responder status `410 Gone` ou `404 Not Found`, a linha correspondente em `push_subscriptions` é excluída imediatamente no banco com `DELETE FROM push_subscriptions WHERE endpoint = $1`. |
| **Ataque de Cross-Site Request Forgery (CSRF)** | Sites maliciosos tentarem inscrever endpoints arbitrários ou marcar notificações em nome do usuário. | Validação estrita do header `origin` vs `host` em todos os endpoints mutantes (`/api/push/*` e `/api/notifications/*`). Ações autenticadas exclusivamente via sessão ativa (`auth()`). |
| **Quebra de Autorização (IDOR)** | Usuário mal-intencionado tentar ler, marcar como lida ou excluir notificação de outro usuário. | Todas as queries e mutations SQL filtram obrigatoriamente por `userId = session.user.id`. Nenhuma rota aceita `userId` vindo do corpo da requisição ou parâmetro de rota. |
| **Abuso de Disparos e Esgotamento de Rate Limit** | Chamadas repetidas de testes ou tempestade de notificações disparadas por crons com erro. | - **Rate Limiting em Memória/KV**: Máximo de 10 chamadas de teste por minuto por usuário.<br>- **Deduplicação com Cooldown**: A mesma notificação de evento (ex: conta X vencendo hoje) só pode ser despachada uma vez por janela diária via chave de entrega única. |
| **Falha em Cascata de Serviços Externos** | Queda da API do Telegram ou latência nos servidores da Apple (APNs) travando a execução do cron e estourando o timeout da Vercel (300s). | Disparos para gateways externos com timeout estrito de 5 segundos e isolamento total via `Promise.allSettled`. Uma falha no canal de Push ou Telegram nunca bloqueia o registro da notificação in-app. |

---

## 6. Roteiro de Implementação Sugerido (Passo a Passo)

1. **Fase 1 — Modelagem e Persistência de Subscriptions (Sem Migration em Prod):**
   - Criar arquivo de migração Drizzle aditiva para `push_subscriptions`, `in_app_notifications` e `user_notification_preferences`.
   - Implementar endpoints autenticados `/api/push/subscribe` e `/api/push/unsubscribe`.
   - Atualizar a tela `/configuracoes` para permitir gerenciar dispositivos conectados.

2. **Fase 2 — Dispatcher Central (`src/server/notifications/dispatcher.ts`):**
   - Implementar o serviço central com os 3 drivers de transporte (`InAppDriver`, `WebPushDriver`, `TelegramDriver`).
   - Conectar os crons existentes (`daily-summary`, `insights`, `monthly`) para despachar através do `NotificationDispatcher`.

3. **Fase 3 — Interface de Notificações In-App (UI):**
   - Adicionar o ícone de sino e badge reativo no TopBar.
   - Criar componente Sheet/Popover com listagem, badge de não lidas e marcação instantânea.
   - Criar página completa `/notificacoes`.

4. **Fase 4 — Homologação, Testes e Ativação em Produção:**
   - Testes unitários com Vitest cobrindo o dispatcher, limpeza de 410 e autorização.
   - Aplicação autorizada da migration em produção.
   - Teste pontual no iPhone PWA e no painel in-app antes do roll-out definitivo.
