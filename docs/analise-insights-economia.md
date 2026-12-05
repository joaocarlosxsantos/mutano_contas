# Análise de Lacunas e Oportunidades: Insights Diários, Economia e Evolução Financeira

> **Data:** 25/11/2026  
> **Objetivo:** Auditar o estado atual do repositório frente à meta do dono de ser o **melhor app financeiro pessoal** para:  
> (a) Insights diários acionáveis;  
> (b) Identificação clara de pontos de economia em R$;  
> (c) Evolução visual e comparativa dos gastos;  
> (d) Só o estritamente necessário (sem poluição visual, sem complexidade desnecessária, YAGNI).

---

## 1. Mapeamento do que já existe vs. 4 Objetivos

| Objetivo | Arquivo:Linha | O que faz | Avaliação de Qualidade |
| :--- | :--- | :--- | :--- |
| **(a) Insights Diários** | `src/lib/spending-forecast.ts:44-142` | `spendingForecast`: calcula média móvel robusta ponderada por dia da semana (`weekdayCents`), gasto variável de hoje (`spentToday`), envelope/teto diário de gasto variável (`allowance`, `remainingTodayCents`), ritmo vs. renda, dia mais caro da semana e comparativo com o dia de referência. | **Forte no cálculo / Fraco na exposição na UI**: O algoritmo é maduro, elimina outliers via corte interquartil (`robustMean`) e trata dias civis UTC. Contudo, essa riqueza fica quase que exclusivamente restrita aos crons/Telegram. A UI web quase não consome essa inteligência. |
| **(a) Insights Diários** | `src/lib/daily-budget.ts:23-59` | `calculateDailyBudget`: divide o saldo livre do mês pelos dias restantes gerando o valor diário disponível. | **Médio**: Apresentado no painel (`DailyBudgetCard`), mas usa divisão linear simplória (não pondera fins de semana ou despesas fixas pendentes no mês). |
| **(a) Insights Diários** | `src/server/notifications/financial-content.ts:15-34` | `dailyFinancialEvent`: gera o resumo matinal (08h) com projeção mensal (sobra/falta), gasto variável de hoje vs. teto e movimentação de ontem. | **Forte**: Muito contextualizado, alerta explicitamente quando há "histórico curto" (< 14 dias) ou "dados parciais". |
| **(a) Insights Diários** | `src/server/notifications/financial-content.ts:37-56` | `financialInsightEvents`: detecta desvio diário atípico (> 150% da média dos últimos 30 dias na categoria, mín. R$ 10) e cobrança recente de assinatura. | **Forte no backend / Fraco na UI**: Gera evento para push/telegram e insere na caixa de notificações (`in_app_notifications`), mas não existe um banner contextual ou feed diário ao navegar em `/insights` ou `/painel`. |
| **(b) Pontos de Economia** | `src/lib/subscriptions.ts:65-189` | `detectSubscriptions`: detecta cobranças recorrentes no extrato, cadência mensal/anual e aponta aumentos de preço (`hasPriceIncrease`, `priceIncreaseCents`, `priceIncreasePct`). | **Forte na detecção / Fraco na ação de economia**: Detecta aumentos de mensalidade com precisão, mas não calcula o impacto anualizado acumulado em R$ nem aponta serviços redundantes/esquecidos. |
| **(b) Pontos de Economia** | `src/lib/budget-suggestions.ts:46-78` | `calculateCategorySuggestion`: sugere tetos de orçamento por categoria com base na mediana dos últimos 3 meses (eliminando picos anômalos). | **Forte na lógica / Fraco na proatividade**: Permanece passivo na tela de orçamentos; não atua como insight sugerindo: "Se você cortar R$ 200 em Delivery para voltar à sua mediana, economiza R$ 2.400/ano". |
| **(b) Pontos de Economia** | `src/lib/alerts.ts:30-41` | `buildBudgetAlerts`: alerta de orçamento estourado (`r.status === "estourou"`). | **Fraco**: É puramente reativo (notifica apenas quando o teto já foi violado, sem aviso preventivo de ritmo de queima). |
| **(b) Pontos de Economia** | `src/app/(app)/insights/page.tsx:260-265` | Bloco `biggestDrop`: destaca a categoria com maior redução de gasto mês a mês ("Economia de R$ X"). | **Médio**: Reconhece a redução retroativa de gastos passados, mas não propõe economia ativa para o mês em curso. |
| **(c) Evolução dos Gastos** | `src/app/(app)/insights/page.tsx:100-181` | Mostra ritmo de fechamento projetado, gráfico de fluxo fixo vs. variável nos últimos 6 meses (`FixedVariableChart`), proporção de custos fixos e comparativo de despesas totais vs. mês anterior. | **Forte**: Visual limpo, sem firulas visuais, paleta consistente, foco em números absolutos e percentuais claros. |
| **(c) Evolução dos Gastos** | `src/app/(app)/insights/page.tsx:183-266` | Comparativo detalhado categoria a categoria (`categoryDeltas`), maiores gastos pontuais do mês e destaque para a categoria que mais subiu (`biggestJump`). | **Forte**: Ordenação por módulo de variação (|delta|), facilitando identificar na hora o que desequilibrou o mês. |
| **(c) Evolução dos Gastos** | `src/lib/spending-forecast.ts:118-121` | Comparativo "mês atual até o dia D vs. mês anterior até o mesmo dia D". | **Forte no algoritmo / Oculto na UI**: Evita o erro clássico de comparar dia 10 com o mês anterior inteiro fechado, mas essa métrica hoje não está na tela `/insights`. |
| **(d) Só o Necessário** | Arquitetura geral e `src/server/notifications/cadence.ts` | Funções puras em `src/lib/`, sem dependências pesadas de IA para contas matemáticas óbvias; limite rígido de até 3 notificações externas/dia com reserva de 1 para urgências (`RESERVED_URGENT_DELIVERIES`), agrupamento de mensagens (`groupNotificationEvents`), silêncio noturno respeitado. | **Muito Forte**: O projeto não sofre de "inchaço de dashboard". Falta apenas trazer o que o backend já computa para os lugares certos da tela sem adicionar poluição. |

---

## 2. Análise de Lacunas frente a Apps Líderes (Mobills, Organizze, Copilot, YNAB)

Restrito estritamente aos 4 objetivos (sem adicionar firulas sociais, gamificação inútil ou gráficos complexos):

1. **Ritmo de Gasto Diário Ponderado ("Safe-to-Spend" Diário):**
   - *O que Copilot e YNAB fazem:* Em vez de apenas dividir o saldo restante pelo número de dias, ponderam o dia da semana (sabendo que sextas, sábados e domingos consomem mais) e isolam contas fixas já agendadas.
   - *Lacuna no Mutano Contas:* O cálculo já existe em `spendingForecast` (`weekdayCents` e `allowance`), mas a UI do app web (`/painel` e `/insights`) exibe apenas uma média linear fria.
2. **Comparativo "Maçãs com Maçãs" no Mês Corrente (Até o mesmo dia):**
   - *O que Mobills e Organizze fazem:* Quando o usuário consulta no dia 15, o app compara os primeiros 15 dias do mês com os primeiros 15 dias do mês anterior.
   - *Lacuna no Mutano Contas:* Na página `/insights`, o comparativo de despesas do mês corrente contrasta o valor acumulado parcial com o mês anterior *completo* (30/31 dias), gerando falsa impressão de economia nos primeiros 20 dias do mês.
3. **Consolidação de "Vazamento Financeiro" em Assinaturas (Custo Anualizado):**
   - *O que Copilot e Mobills fazem:* Totalizam quanto as assinaturas ativas representam no ano (ex.: "Você gasta R$ 3.840/ano com 9 assinaturas") e apontam cobranças que sofreram aumento silencioso de preço.
   - *Lacuna no Mutano Contas:* O app detecta as assinaturas via `detectSubscriptions`, mas não expõe na interface o valor consolidado anualizado nem sugere metas de corte de recorrências.
4. **Destaque do Gasto Anormal do Dia na UI Web:**
   - *O que YNAB e Copilot fazem:* Um card compacto no topo do app no próprio dia: "Hoje você teve um gasto atípico de R$ 180 em Restaurantes (3x a sua média para terças)".
   - *Lacuna no Mutano Contas:* O app gera isso para Telegram/Push nos crons das 14h/20h, mas se o usuário abre a aplicação web, não há indicação contextual no topo de `/insights` ou `/painel`.
5. **Sugestão de Economia Tangível em R$ Conectada a Metas:**
   - *O que YNAB e Guiabolso faziam com eficácia:* Traduzir percentuais em impacto real: "Se você reduzir 15% em Alimentação Fora (economia de R$ 180/mês), você antecipa sua Meta 'Reserva de Emergência' em 3 meses".
   - *Lacuna no Mutano Contas:* O app calcula `monthsToTarget` em `finance.ts`, mas não conecta os excessos de categoria aos prazos das metas.

---

## 3. Lista Priorizada de 8 Melhorias (Valor x Esforço)

Todas as melhorias abaixo focam em **insights acionáveis**, aproveitam dados **já existentes** no banco/lib e respeitam a diretriz de **só o necessário**:

### 1. Ritmo de Gasto Diário Ponderado na UI (`/painel` e `/insights`)
- **O que faz:** Substitui o cálculo linear simples pelo envelope ponderado por dia da semana (`weekdayCents` de `spendingForecast`), exibindo: cota segura de hoje, quanto já foi gasto hoje e saldo restante do dia.
- **Dados que já temos:** `allowance`, `remainingTodayCents`, `spentToday`, `weekdayCents` já calculados em `src/lib/spending-forecast.ts`.
- **Arquivos a tocar:** `src/app/(app)/painel/daily-budget-card.tsx`, `src/app/(app)/insights/page.tsx`, `src/lib/daily-budget.ts`.
- **Esforço:** **P** (cálculo já pronto; apenas plugar o resultado na interface).

### 2. Comparativo Mês Corrente vs. Mês Anterior "Até o Mesmo Dia"
- **O que faz:** Na página `/insights`, quando visualizando o mês atual, compara o gasto do dia 1 até hoje com o dia 1 até o mesmo dia do mês anterior (ex.: *"Até o dia 14: R$ 2.100 vs R$ 1.850 no mês anterior (+13%)"*), além de manter a projeção de fechamento.
- **Dados que já temos:** Regra de período transcorrido em `src/lib/spending-forecast.ts:118-121` e query de agregação em `src/server/queries.ts`.
- **Arquivos a tocar:** `src/server/queries.ts` (helper de soma até dia de corte), `src/app/(app)/insights/page.tsx`.
- **Esforço:** **P**.

### 3. Card de Transação Atípica do Dia em Destaque no App
- **O que faz:** Exibe um card minimalista e descartável no topo de `/insights` e `/painel` quando houver transação do dia cujo valor supere 3x a média daquele dia da semana ou categoria com gasto diário > 150% da média histórica. Permite tocar para ver o lançamento.
- **Dados que já temos:** Regras de corte já validadas em `src/server/notifications/financial-content.ts:41-45` e `src/lib/spending-forecast.ts:128-129`.
- **Arquivos a tocar:** `src/app/(app)/insights/page.tsx`, `src/app/(app)/painel/page.tsx`, componente novo `src/components/atypical-spending-banner.tsx`.
- **Esforço:** **P**.

### 4. Totalizador Anual de Assinaturas e Oportunidades de Corte
- **O que faz:** Adiciona no topo de `/recorrentes` e em `/insights` o total comprometido por ano em assinaturas (ex.: *"Você gasta R$ 2.940/ano em assinaturas"*), destacando em um badge os serviços com aumento recente de preço e o valor da economia se cancelados.
- **Dados que já temos:** Retorno de `getDetectedSubscriptions` (`currentAmountCents`, `cadence`, `hasPriceIncrease`, `priceIncreaseCents`).
- **Arquivos a tocar:** `src/app/(app)/recorrentes/page.tsx`, `src/app/(app)/insights/page.tsx`.
- **Esforço:** **P**.

### 5. Alerta Preventivo de Ritmo de Queima do Orçamento ("Burn Rate")
- **O que faz:** Alerta preventivo quando uma categoria atinge um percentual de gasto desproporcional ao dia do mês (ex.: no dia 10 já gastou 60% do orçamento previsto). Indica o valor diário máximo recomendado até o fim do mês para não estourar.
- **Dados que já temos:** Condição já prevista em `src/lib/spending-forecast.ts:133-135` (`spent > budget.limitCents * day / daysInMonth`).
- **Arquivos a tocar:** `src/lib/alerts.ts` (`buildBudgetAlerts`), `src/server/notifications/alerts-build.ts`, `src/app/(app)/painel/alerts-card.tsx`.
- **Esforço:** **M**.

### 6. Tradutor de Economia em R$ para Aceleração de Metas
- **O que faz:** Nas categorias variáveis com gasto acima da média, exibe uma linha de insight acionável: *"Economizar R$ 150/mês em Alimentação Fora antecipa sua meta 'Reserva' em 2 meses"*.
- **Dados que já temos:** `calculateCategorySuggestion` (`src/lib/budget-suggestions.ts`), `monthsToTarget` (`src/lib/finance.ts`) e `getGoals` (`src/server/queries.ts`).
- **Arquivos a tocar:** `src/app/(app)/insights/page.tsx`, `src/components/savings-goal-nudge.tsx`.
- **Esforço:** **M**.

### 7. Feed Unificado de Insights Objetivos no App
- **O que faz:** Apresenta na tela `/insights` um bloco com os insights textuais gerados por `spendingForecast.insights` (ex.: *"Ontem você gastou 35% a menos que seu padrão de terças"*, *"Sua categoria Transporte subiu R$ 140 nesta semana"*, *"Fim do mês projeta sobra de R$ 380"*).
- **Dados que já temos:** Array de strings já construído em `src/lib/spending-forecast.ts:111-140`.
- **Arquivos a tocar:** `src/app/(app)/insights/page.tsx`, `src/server/queries.ts` (ou wrapper para invocar `spendingForecast` no contexto da página web).
- **Esforço:** **M**.

### 8. Detector de Recorrências Duplicadas ou em Conflito
- **O que faz:** Identifica pagamentos de serviços da mesma categoria ocorrendo no mesmo período mensal (ex.: duas assinaturas de streaming de vídeo de alto valor ou mais de um plano em software equivalente) e calcula o valor de economia com a consolidação.
- **Dados que já temos:** Histórico de lançamentos categorizados e tabela de padrões de merchants em `src/lib/subscriptions.ts:40-49`.
- **Arquivos a tocar:** `src/lib/subscriptions.ts`, `src/app/(app)/recorrentes/page.tsx`.
- **Esforço:** **G** (demanda regras refinadas de agrupamento por tipo de serviço para evitar falsos positivos).

---

## 4. Estratégia de Entrega no App e no Telegram (Cadência e Silêncio)

A entrega desses insights diários respeita rigorosamente a governança já consolidada em `src/server/notifications/`:

### 4.1. No Telegram
- **08:00 BRT (`dailyFinancialEvent` via cron `daily-summary`):**
  - O resumo matinal já é o dono dos números de saldo, projeção de sobra/falta do mês e limite de gasto seguro para o dia.
  - A mensagem deve manter sua estrutura concisa (máximo 4 a 5 linhas úteis) com botão inline *"Abrir no app"* direcionando para `/insights` ou `/painel`.
- **14:00 e 20:00 BRT (`financialInsightEvents` via cron `insights`):**
  - Envio **apenas sob gatilho de fato financeiro relevante**:
    1. Gasto atípico registrado no dia (> 150% da média histórica na categoria);
    2. Cobrança de assinatura identificada no dia (especialmente se houve reajuste de preço).
  - Se nenhum fato relevante ocorreu, o disparo externo é **completamente suprimido** (zero ruído, sem mensagens vazias).
  - Respeita o teto de 3 interrupções externas/dia por usuário (`MAX_EXTERNAL_DELIVERIES_PER_DAY`) e a reserva para contas a vencer (`RESERVED_URGENT_DELIVERIES`).

### 4.2. No PWA / Web Push
- **Formatação Compacta e Segura:**
  - Payload restrito a no máximo 180 caracteres (`policy.ts:37-39`), direto ao ponto:  
    *Exemplo:* `🛍️ Gasto acima do usual em Alimentação: R$ 180,00. Toque para ver no app.`
  - **Modo Discreto (`discretePushMode`):** Se ativado nas preferências do usuário, oculta valores e nomes de estabelecimento na tela de bloqueio do celular (*"Você tem um novo insight financeiro. Abra o app para conferir."*).
  - Clique na notificação abre diretamente a rota contextual (`actionUrl: "/insights"` ou `"/recorrentes"`).

### 4.3. No App Web / PWA (In-App)
- **Horário de Silêncio (`isQuiet`):**
  - O horário de silêncio (padrão 22:00 às 08:00 BRT, customizável em `user_notification_preferences`) bloqueia push e Telegram, mas **nunca bloqueia a gravação in-app** (`channelInApp`).
  - O sino de notificações recebe todos os eventos de forma persistente.
- **Carregamento On-Demand (Zero Atraso de Cron):**
  - Ao entrar em `/insights` ou `/painel`, o app roda o cálculo do dia diretamente com os dados mais recentes do banco.
  - O usuário que não habilitou Telegram ou Web Push não é penalizado: ele visualiza o ritmo diário e os insights atualizados no instante em que abre o aplicativo.

---

## Conclusão e Próximos Passos Recomendados

O Mutano Contas já dispõe de algoritmos matemáticos refinados em `src/lib/spending-forecast.ts` e `src/lib/subscriptions.ts`. O maior salto de valor com o menor esforço (P0/P1) consiste em **conectar essas funções puras à tela de `/insights` e ao `/painel`**, sanando o comparativo de mês parcial e trazendo a cota diária ponderada para o usuário final, com total fidelidade ao princípio de **só o necessário**.
