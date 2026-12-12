# Auditoria de Limpeza e Simplificação — Mutano Contas (financeiro_2)

**Data da auditoria**: 25/11/2026  
**Objetivo do aplicativo**: Foco absoluto em *insights diários, economia e evolução de gastos pessoais*.  
**Escopo**: Levantamento sistemático de rotas, telas, código morto, dependências, documentações e funcionalidades redundantes para descarte seguro.

---

## 1. Inventário e Classificação Geral

A tabela abaixo classifica todos os itens auditados em:
- **ESSENCIAL**: Crítico para o funcionamento e para o core de insights/economia.
- **UTIL**: Agrega valor, mas pode ser otimizado ou simplificado.
- **DESNECESSARIO**: Código morto, redundância, desvio de objetivo ou bloat.

| Item | Tipo | Classificação | Evidência (arquivo:linha) | Risco de Remover | Recomendação |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Painel (`/painel`)** | Tela | ESSENCIAL | `src/app/(app)/painel/page.tsx:1`<br>`src/components/navigation-model.ts:10` | Alto (tela principal do sistema) | Manter como cockpit financeiro central. |
| **Insights (`/insights`)** | Tela | ESSENCIAL | `src/app/(app)/insights/page.tsx:1`<br>`src/components/navigation-model.ts:11` | Alto (essência do app) | Manter e aprofundar diagnósticos de economia. |
| **Lançamentos (`/lancamentos`)** | Tela | ESSENCIAL | `src/app/(app)/lancamentos/page.tsx:1`<br>`src/components/navigation-model.ts:14` | Alto (core de movimentações) | Manter como extrato e feed contábil canônico. |
| **Contas (`/contas`)** | Tela | ESSENCIAL | `src/app/(app)/contas/page.tsx:1`<br>`src/components/navigation-model.ts:15` | Alto (gestão de contas e cartões) | Manter como a interface canônica para contas/saldos. |
| **Configurações (`/configuracoes`)** | Tela | ESSENCIAL | `src/app/(app)/configuracoes/page.tsx:1`<br>`src/components/navigation-model.ts:30` | Alto (perfil, renda, categorias) | Manter para configurações gerais de usuário. |
| **AccountsPanel em Configurações** | Componente / Subtela | DESNECESSARIO | `src/app/(app)/configuracoes/accounts-panel.tsx:1`<br>`src/app/(app)/configuracoes/page.tsx:81` | Baixo (gestão completa já existe em `/contas`) | Remover o painel duplicado e colocar apenas um link para `/contas`. |
| **Recorrentes (`/recorrentes`)** | Tela | UTIL | `src/app/(app)/recorrentes/page.tsx:1`<br>`src/components/navigation-model.ts:16` | Médio (gerencia assinaturas e repetições) | Manter e incorporar gestão de contas a pagar aqui. |
| **Contas a Pagar (`/contas-a-pagar`)** | Tela | UTIL | `src/app/(app)/contas-a-pagar/page.tsx:1`<br>`src/components/navigation-model.ts:20` | Médio (conceito sobreposto a `/recorrentes`) | Unificar com `/recorrentes` sob uma visão única de despesas fixas/vencimentos. |
| **Grupos e Acertos (`/contas-a-pagar/grupos`)** | Tela / Sub-rota | DESNECESSARIO | `src/app/(app)/contas-a-pagar/grupos/page.tsx:1`<br>`src/app/(app)/contas-a-pagar/page.tsx:45` | Baixo a Médio (não afeta uso individual; tabelas no DB) | Remover telas e rotas de rateio coletivo estilo Splitwise. |
| **Detalhe de Grupo (`/contas-a-pagar/grupos/[id]`)** | Tela / Sub-rota | DESNECESSARIO | `src/app/(app)/contas-a-pagar/grupos/[groupId]/page.tsx:1`<br>`src/server/shared-groups.ts:7` | Baixo a Médio | Remover junto com o módulo de grupos. |
| **Módulo Shared Groups (DB e Server Actions)** | Banco / Server | DESNECESSARIO | `src/db/schema.ts:807-860`<br>`src/server/actions/shared-groups.ts:1` | Médio (exige migration de drop das 5 tabelas) | Criar migration para remover as tabelas `shared_*` e deletar action/testes. |
| **Orçamento (`/orcamento`)** | Tela | ESSENCIAL | `src/app/(app)/orcamento/page.tsx:1`<br>`src/components/navigation-model.ts:21` | Alto (teto de gastos é pilar de economia) | Manter e integrar com alertas de estouro. |
| **Metas (`/metas`)** | Tela | ESSENCIAL | `src/app/(app)/metas/page.tsx:1`<br>`src/components/navigation-model.ts:22` | Alto (reserva de emergência e poupança) | Manter para foco em construção de patrimônio. |
| **Dívidas (`/dividas`)** | Tela | UTIL | `src/app/(app)/dividas/page.tsx:1`<br>`src/components/navigation-model.ts:23` | Médio (relevante apenas para endividados) | Manter, porém isolada sem poluir o fluxo diário. |
| **Projeções (`/projecoes`)** | Tela | DESNECESSARIO | `src/app/(app)/projecoes/page.tsx:1`<br>`src/components/navigation-model.ts:24` | Baixo (simulação hipotética; desvia do dia a dia) | Remover rota/tela. Permite eliminar `projection-chart` e simplificar `recharts`. |
| **Importar (`/importar`)** | Tela | ESSENCIAL | `src/app/(app)/importar/page.tsx:1`<br>`src/components/navigation-model.ts:17` | Alto (entrada via OFX/CSV) | Manter. |
| **Conexões Open Finance (`/configuracoes/integracao`)** | Tela | UTIL | `src/app/(app)/configuracoes/integracao/page.tsx:1`<br>`src/components/navigation-model.ts:27` | Médio (sincronização automática via Pluggy) | Manter enquanto a integração com Open Finance estiver ativa. |
| **Notificações (`/notificacoes`)** | Tela | UTIL | `src/app/(app)/notificacoes/page.tsx:1`<br>`src/components/sidebar.tsx:33` (via bell) | Médio (central de avisos do usuário) | Manter acessível via sino no topo; não poluir a sidebar. |
| **Usuário e Perfil (`/usuario`)** | Tela | UTIL | `src/app/(app)/usuario/page.tsx:1`<br>`src/components/user-menu-footer.tsx:18` | Alto (dados cadastrais e IA API key) | Manter no rodapé do menu. |
| **Sessão Inválida (`/sessao-invalida`)** | Tela | ESSENCIAL | `src/app/sessao-invalida/page.tsx:1`<br>`src/app/(app)/layout.tsx:29` | Alto (proteção contra loops de sessão corrompida) | Manter. |
| **API Auth (`/api/auth/[...nextauth]`)** | API | ESSENCIAL | `src/app/api/auth/[...nextauth]/route.ts:1` | Crítico (autenticação NextAuth) | Manter intacto. |
| **API Chat (`/api/chat`)** | API | ESSENCIAL | `src/app/api/chat/route.ts:1`<br>`src/components/site-chat.tsx:125` | Alto (assistente de IA no app) | Manter. |
| **API Cron Alertas (`/api/cron/alerts`)** | API | UTIL | `src/app/api/cron/alerts/route.ts:1` | Baixo (disparado por trigger externo de cron) | Manter ou consolidar no cron diário. |
| **API Cron Resumo Diário (`/api/cron/daily-summary`)** | API | ESSENCIAL | `src/app/api/cron/daily-summary/route.ts:1`<br>`src/server/notifications/cron.test.ts:5` | Alto (entrega matinal Telegram/Push) | Manter. |
| **API Cron Insights (`/api/cron/insights`)** | API | ESSENCIAL | `src/app/api/cron/insights/route.ts:1` | Alto (geração dos insights diários/semanais) | Manter. |
| **API Cron Insights Mensal (`/api/cron/insights/monthly`)** | API | ESSENCIAL | `src/app/api/cron/insights/monthly/route.ts:1` | Alto (fechamento de mês do usuário) | Manter. |
| **API Backup (`/api/exportar/backup`)** | API | UTIL | `src/app/api/exportar/backup/route.ts:1`<br>`src/app/(app)/configuracoes/backup-button.tsx:45` | Médio (segurança de dados do usuário) | Manter. |
| **API Exportar Lançamentos (`/api/exportar/lancamentos`)** | API | UTIL / PARCIAL | `src/app/api/exportar/lancamentos/route.ts:1`<br>`src/app/(app)/lancamentos/export-menu.tsx:28` | Baixo para remoção do formato XLSX | Manter apenas CSV; descontinuar suporte a Excel (.xlsx). |
| **API Exportar Relatório PDF (`/api/exportar/relatorio`)** | API | DESNECESSARIO | `src/app/api/exportar/relatorio/route.ts:1`<br>`src/app/(app)/lancamentos/export-menu.tsx:32` | Baixo (recurso supérfluo; navegador imprime nativamente) | Remover rota e desinstalar a biblioteca `pdfkit`. |
| **API Notificações & Preferências (`/api/notifications*`)** | API | UTIL | `src/app/api/notifications/route.ts:1`<br>`src/components/notification-center.tsx:23` | Médio (feed de notificações in-app) | Manter. |
| **API Open Finance Webhook (`/api/open-finance/webhook`)** | API | UTIL | `src/app/api/open-finance/webhook/route.ts:1` | Médio (webhooks do Pluggy) | Manter. |
| **API Push Subscriptions (`/api/push/subscriptions`)** | API | UTIL | `src/app/api/push/subscriptions/route.ts:1`<br>`src/components/logout-button.tsx:16` | Médio (Web Push PWA) | Manter. |
| **API Sessão Inválida (`/api/sessao-invalida`)** | API | ESSENCIAL | `src/app/api/sessao-invalida/route.ts:1`<br>`src/app/sessao-invalida/page.tsx:11` | Médio (logout limpo forçado) | Manter. |
| **API Telegram Webhook (`/api/telegram/webhook`)** | API | ESSENCIAL | `src/app/api/telegram/webhook/route.ts:1` | Crítico (captura rápida e comandos do bot) | Manter. |
| **API IA API Key (`/api/usuario/ia-api-key`)** | API | UTIL | `src/app/api/usuario/ia-api-key/route.ts:1`<br>`src/app/(app)/usuario/ai-key-card.tsx:59` | Médio (configuração BYOK da IA) | Manter. |
| **Componente StatTile (`StatTile`)** | Código Morto | DESNECESSARIO | `src/components/ui/stat.tsx:6`<br>0 imports no projeto inteiro | Zero (nenhum componente utiliza) | Deletar `src/components/ui/stat.tsx`. |
| **Módulo Proactive Copy (`proactiveLines`)** | Código Morto | DESNECESSARIO | `src/server/telegram/proactive-copy.ts:10`<br>Usado apenas em `proactive-copy.test.ts:1` | Zero (não é importado em produção) | Deletar `src/server/telegram/proactive-copy.ts` e seu teste. |
| **Função `buildCategorySuggestions`** | Código Morto | DESNECESSARIO | `src/lib/budget-suggestions.ts:123`<br>0 chamadas no projeto inteiro | Zero (lógica não utilizada) | Remover export e função de `budget-suggestions.ts`. |
| **Função `totalMonthlyInterest`** | Código Morto | DESNECESSARIO | `src/lib/debts.ts:56`<br>0 chamadas (cálculo duplicado feito em `queries.ts:1076`) | Zero | Remover função de `src/lib/debts.ts`. |
| **Tipo `ProjectionScenario`** | Código Morto | DESNECESSARIO | `src/lib/finance.ts:131`<br>0 usos fora de `finance.ts` | Zero | Remover tipo órfão de `src/lib/finance.ts`. |
| **Dependência `exceljs`** | Dependência | DESNECESSARIO | `package.json:20`<br>Usado apenas em `api/exportar/lancamentos/route.ts:2` | Baixo (exportação CSV cobre 100% da necessidade de planilhas) | Desinstalar dependência e remover geração de .xlsx. |
| **Dependência `pdfkit` & `@types/pdfkit`** | Dependência | DESNECESSARIO | `package.json:25, 41`<br>Usado apenas em `api/exportar/relatorio/route.ts:2` | Baixo (PDF imperativo complexo e pesado) | Desinstalar dependências e remover gerador de PDF. |
| **Dependência `recharts`** | Dependência | UTIL / DISPENSÁVEL | `package.json:29`<br>Usado apenas em `monthly-flow.tsx:4` e `projection-chart.tsx:4` | Médio (gráficos do fluxo mensal) | Se `/projecoes` for removida, substituir fluxo mensal por barras CSS nativas e desinstalar. |
| **Script `telegram-webhook.test.ps1`** | Script | DESNECESSARIO | `scripts/telegram-webhook.test.ps1:1`<br>0 referências no projeto | Zero (script de teste manual abandonado) | Deletar arquivo. |
| **Script `probe-gemini.mjs`** | Script | DESNECESSARIO | `scripts/probe-gemini.mjs:1`<br>Utilitário manual pontual de teste de API Key | Zero (não é parte do pipeline de build ou runtime) | Mover para scratch ou deletar. |
| **Diretório `docs/marca/monograma/`** | Assets / Docs | DESNECESSARIO | `docs/marca/monograma/comparativo.png` (247 KB)<br>15+ variações descartadas (A, B, C) | Zero (não usado pelo app nem pela documentação ativa) | Deletar pasta inteira `docs/marca/monograma/`. |
| **Documentos de QA e Verificação Passados** | Documentação | DESNECESSARIO | 10 arquivos (`docs/qa-*.md`, `docs/revisao-*.md`, `docs/t17b-*.md`) | Zero (histórico de sprints passadas) | Arquivar em pasta de histórico ou remover do repositório ativo. |
| **Planos de Feature Duplicados/Obsoletos** | Documentação | DESNECESSARIO | `docs/bot-telegram-plano.md`<br>`docs/plano-redesign-amoled.md`<br>`docs/plano-notificacoes.md` | Zero (funcionalidades já concluídas e consolidadas) | Remover para evitar desinformação técnica. |
| **Base RAG Lexical (`docs/ajuda/`)** | Documentação / DB | ESSENCIAL | `docs/ajuda/catalogo.md`, `manifest.json`<br>`scripts/build-ai-knowledge.mjs:1` | CRÍTICO (remover quebra o build do projeto e o chat) | **NÃO TOCAR**. Alimentador oficial do RAG lexical. |

---

## 2. Análise Detalhada dos 5 Eixos

### Eixo 1: Telas e Rotas (Navegação, Orfandade e Duplicações)
- **Navegação Desktop (`Sidebar`) e Mobile (`BottomNav`)**:
  - A barra lateral desktop expõe 13 itens divididos em 5 seções (`Visão geral`, `Movimentações`, `Planejamento`, `Integração`, `Conta`).
  - O `BottomNav` mobile prioriza `/painel`, `/lancamentos`, `/contas` e o modal rápido `Lançar`, enviando as outras telas para o menu "Mais".
- **Rotas sem link direto no menu**:
  - `/contas-a-pagar/grupos` e `/contas-a-pagar/grupos/[groupId]`: Não constam no `navigationSections`. São alcançadas apenas por um botão secundário em `/contas-a-pagar/page.tsx:45`.
  - `/notificacoes`: Não está em `navigationSections`. Acessada exclusivamente pelo ícone de sino no header mobile (`NotificationBell`) ou via link interno em `/configuracoes`.
- **Duplicações de Telas**:
  - **`/contas` vs `AccountsPanel` em `/configuracoes`**: O painel `AccountsPanel` (`src/app/(app)/configuracoes/accounts-panel.tsx`) duplica as mesmas operações de CRUD de contas e cartões já existentes na tela `/contas`.
  - **`/contas-a-pagar` vs `/recorrentes`**: Ambos gerenciam cobranças periódicas mensais com listas de regras e painéis de pendências com filtros de mês (`PendingPanel` vs `BillsPendingBanner`).

### Eixo 2: Código Morto (Exports, Componentes e Dependências)
- **Componentes mortos**: `StatTile` em `src/components/ui/stat.tsx` não possui nenhum import em todo o código-fonte (0 usos).
- **Módulos inteiros sem import**: `src/server/telegram/proactive-copy.ts` possui 0 referências em código de produção (apenas é testado por seu próprio arquivo `.test.ts`).
- **Funções exportadas sem consumo**:
  - `buildCategorySuggestions` em `src/lib/budget-suggestions.ts:123` (0 chamadas).
  - `totalMonthlyInterest` em `src/lib/debts.ts:56` (0 chamadas, a query em `queries.ts:1076` já computa inline).
  - `ProjectionScenario` em `src/lib/finance.ts:131` (tipo órfão).
- **Dependências pesadas descartáveis**:
  - `exceljs` (^4.4.0): Usado apenas na rota de exportação XLSX. Pesa no bundle e na instalação.
  - `pdfkit` (^0.20.2) + `@types/pdfkit`: Usado exclusivamente em `src/app/api/exportar/relatorio/route.ts` para gerar PDF procedural. Pode ser substituído por impressão CSS nativa (`window.print()`).
  - `recharts` (^3.10.1): Pode ser removido caso a tela de `/projecoes` seja eliminada e o gráfico de `/painel` utilize SVG nativo.

### Eixo 3: Documentação, Scripts e Arquivos Grandes
- **Docs de Sprints/QA Passados**: 10 arquivos ocupando mais de 100 KB de relatórios de testes pontuais já concluídos (`qa-t40.md`, `qa-menus-modais.md`, `qa-open-finance.md`, `revisao-conjunto.md`, etc.).
- **Planos duplicados de features finalizadas**: `bot-telegram-plano.md` (duplica `bot-telegram.md`), `plano-notificacoes.md`, `plano-redesign-amoled.md`.
- **Assets de design abandonados**: A pasta `docs/marca/monograma/` contém um arquivo PNG de 247 KB (`comparativo.png`) e 15+ variações de ícones e SVGs de testes descartados.
- **Scripts órfãos**: `scripts/telegram-webhook.test.ps1` possui 0 referências no projeto.
- **Atenção Crítica**: `docs/ajuda/` **NÃO DEVE SER APAGADO**, pois é consumido pelo script de build (`scripts/build-ai-knowledge.mjs`) que alimenta a base de conhecimento do assistente de IA.

### Eixo 4: Funcionalidades Redundantes vs. Objetivo Core
O aplicativo tem como proposta de valor: **insights diários, economia e evolução de gastos pessoais**.
1. **Grupos e Acertos (`/contas-a-pagar/grupos`)**: Rateio de despesas comunitárias (estilo Splitwise). Não tem aderência à disciplina e economia individual. Traz complexidade de 5 tabelas no banco de dados e ações de conciliação entre membros.
2. **Projeções de Longo Prazo (`/projecoes`)**: Simulador hipotético de juros futuros de 5 a 20 anos. Não apoia a tomada de decisão no dia a dia.
3. **Gestão Paralela de Contas a Pagar x Recorrentes**: O usuário precisa entender a diferença arbitrária entre cadastrar um gasto recorrente em `/recorrentes` e cadastrar uma conta a pagar em `/contas-a-pagar`.

### Eixo 5: Riscos de Remoção
- **Remoção de Telas e Rotas (`/projecoes`, `/contas-a-pagar/grupos`)**: Risco mínimo de regressão em outras partes do sistema se retirados os links da barra lateral e do `navigation-model.ts`.
- **Remoção de Tabelas (`shared_groups`, `shared_expenses`, etc.)**: Risco moderado de banco de dados. Requer geração de migration controlada via Drizzle (`drizzle-kit generate`) para executar `DROP TABLE` em cascata de forma idempotente, sem quebrar dados das tabelas centrais de transações.
- **Remoção de `exceljs` e `pdfkit`**: Risco nulo no banco e na autenticação; apenas remove os botões correspondentes no menu de exportação de `/lancamentos`.

---

## 3. Top 10 Remoções de Maior Ganho e Menor Risco

| Ranking | Alvo | Ganho Obtido | Nível de Risco | Esforço |
| :---: | :--- | :--- | :---: | :---: |
| **1** | **Excluir `src/components/ui/stat.tsx`** | Elimina código morto sem nenhum import no repositório. | **Zero** | Trivial (deletar 1 arquivo) |
| **2** | **Excluir `src/server/telegram/proactive-copy.ts` e seu `.test.ts`** | Elimina módulo e testes órfãos desconectados do Telegram ativo. | **Zero** | Trivial (deletar 2 arquivos) |
| **3** | **Excluir `scripts/telegram-webhook.test.ps1` e `scripts/probe-gemini.mjs`** | Limpeza de scripts de teste manual sem uso no build/CI. | **Zero** | Trivial (deletar 2 arquivos) |
| **4** | **Excluir `docs/marca/monograma/` (PNG 247 KB e SVGs)** | Reduz peso do repositório apagando assets descartados de testes de marca. | **Zero** | Trivial (apagar pasta) |
| **5** | **Remover dependência `pdfkit` e rota `/api/exportar/relatorio`** | Reduz dependências nativas CJS pesadas; simplifica menu de exportação. | **Muito Baixo** | Rápido (remover 1 rota e 1 pacote) |
| **6** | **Remover dependência `exceljs` de `/api/exportar/lancamentos`** | Remove pacote pesado de manipulação de planilhas; mantém CSV leve e nativo. | **Muito Baixo** | Rápido (remover 1 pacote e 1 switch) |
| **7** | **Limpar exports mortos (`buildCategorySuggestions`, `totalMonthlyInterest`)** | Reduz ruído em `budget-suggestions.ts`, `debts.ts` e `finance.ts`. | **Zero** | Rápido (editar 3 arquivos) |
| **8** | **Excluir documentações de QA e planos de features já entregues (15 arquivos)** | Limpa ruído e desinformação na pasta `docs/`, mantendo documentação viva e o RAG. | **Zero** | Rápido (remover arquivos legados) |
| **9** | **Remover `AccountsPanel` duplicado de `src/app/(app)/configuracoes`** | Elimina manutenção duplicada de CRUD de contas; centraliza tudo em `/contas`. | **Baixo** | Médio (substituir bloco por link) |
| **10** | **Remover módulo de rateio de grupos (`/contas-a-pagar/grupos` e tabelas `shared_*`)** | Desacopla funcionalidade paralela fora do foco de economia individual; -600 linhas de código e -5 tabelas. | **Médio** | Planejado (migration + remoção de rotas) |
# Atualização de estado (2026-12)

Esta auditoria registra propostas da época em que foi escrita. O estado atual é: `/api/exportar/backup` fornece JSON, `/api/exportar/lancamentos` fornece CSV, e não existe rota de relatório PDF nem exportação Excel. As recomendações abaixo sobre esses formatos são históricas e já foram implementadas.
