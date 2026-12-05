# UX: notificações úteis, sem excesso

Auditoria de código em 14/11/2026. **Entrega atual: somente plano**, por correção do dono. Nenhum código, migration, dependência ou variável de ambiente deve ser alterado nesta etapa. Validação visual e entrega real em dispositivos ainda precisam ocorrer na implementação.

## Diagnóstico e prioridades

| Prioridade | Evidência atual | Retirar, melhorar ou adicionar |
| --- | --- | --- |
| P0 | `notifications/cron-data.ts` usa janela + hash do texto na deduplicação; o mesmo risco pode voltar às 08h, 14h e 20h, ou ao mudar poucos centavos. `alerts-build.ts` limita oito eventos, mas cada evento pode gerar push e Telegram separados. | Retirar repetições por janela/texto; agrupar assuntos e limitar interrupções externas, preservando detalhes na caixa do app. |
| P0 | Resumo, insights e alertas têm crons simultâneos às 08h; no dia 1 soma-se o mensal (`vercel.json`). | Coordenar os disparos concorrentes e priorizar vencimentos. Limite por cron isolado não resolve spam. |
| P0 | `proactiveLines` adiciona falha de sincronização sem flag própria; o produtor de insights pode classificá-la como gastos/previsão. | Corrigir categoria antes do despacho: desligar `syncAlerts` deve impedir esse assunto em todos os canais e resumos. |
| P1 | Resumo diário/semanal e restante de hoje já existem. Insights usam `/painel` inclusive para gastos/assinaturas. O driver proativo do Telegram envia apenas texto, sem botão. | Melhorar conteúdo inicial do push e destino; adicionar ação “Abrir no app” ao Telegram. |
| P1 | `InsightData.subscriptions` é opcional; `loadInsightData` não o preenche no fluxo unificado. | Conectar fatos reais de assinaturas; não confundir recorrência prevista com cobrança realizada. |
| P1 | Preferências já oferecem canais, categorias, silêncio e modo discreto, mas aparecem em uma grade única. Resumos diário/semanal/mensal compartilham `summary`. | Separar visualmente canais, assuntos e privacidade; explicar cadência e limites atuais sem criar controles sem persistência. |
| P1 | `notification-center.tsx` navega somente depois de marcar como lida e recarregar. `sw.js` abre o destino, mas não marca leitura. | A falha ao registrar leitura não deve bloquear a ação principal; fechar a gaveta após abrir o destino. |
| P2 | Títulos são genéricos; filtro “Críticas” depende de `critical`, que os produtores auditados deixam no padrão falso. | Dar significado aos alertas urgentes e à caixa vazia; evitar filtros que parecem não funcionar. |

## Divisão sem conflitos

**A — Codex Dev: lógica/notificações em `src/lib` e `src/server`. B — OpenCode: UI/site/PWA em `src/components`, `src/app/(app)` e `public/sw.js`.** Ambos podem começar em paralelo; executar subtarefas de cada frente na ordem indicada. Não editar arquivos do chat flutuante. A não modifica UI; B não modifica servidor, schema ou contratos HTTP. Qualquer necessidade fora desses limites volta ao Maestro.

Contratos da primeira entrega: manter `NotificationEvent`, preferências e endpoints compatíveis; usar categorias e URLs já permitidas em `policy.ts`. Não adicionar seleção diário/semanal nem horário personalizado de envio sem proposta de persistência aprovada. O silêncio atual suprime canais externos; não prometer fila de reenvio após o silêncio.

### A1 · P0 — Frequência, agrupamento e opt-out correto

- **Arquivos:** `src/server/notifications/{cron.ts,cron-data.ts,alerts-build.ts,dispatcher.ts,drivers.ts,policy.ts}` e testes correspondentes; novos helpers/testes somente nessa pasta ou `src/lib`. Consultar `src/server/telegram/proactive-copy.ts`; evitar alterar suas regras compartilhadas sem verificar os consumidores.
- **Briefing pronto:** “Elimine spam na infraestrutura existente. Use identidade do fato + período, em vez de hash do texto/janela. Filtre categorias antes de agrupar. Agrupe alertas habilitados por assunto/destino, mantendo todos os detalhes elegíveis na caixa do app. Proposta de cadência para aprovação do Maestro antes de implementar: até três interrupções externas por usuário/canal/dia, com reserva para contas/faturas vencendo e risco de saldo; resumo às 08h e insights relevantes às 14h/20h, sem envio vazio. No dia 1, mensal substitui diário; segunda mantém semanal. Faça a reserva do limite persistente e atômica entre crons concorrentes usando a infraestrutura existente; não use contador em memória. Se exigir schema/migration, devolva a necessidade antes de executar.”
- **Aceite:** replay e concorrência não repetem nem ultrapassam o limite aprovado; o mesmo saldo negativo não reaparece só por mudança de centavos; filtros por categoria/canal e silêncio são respeitados inclusive em mensagens agrupadas. `syncAlerts=false` impede texto de sincronização disfarçado de outro tipo. Testar colisão dos crons às 08h, dia 1 em segunda-feira, horário de São Paulo e limite diário. Eventos omitidos de push por limite continuam acessíveis no app; não cortar a coleta em oito e perder as contas restantes. Agrupamento misto abre `/notificacoes`; assunto único abre sua tela.

### A2 · P1 — Conteúdo financeiro e retorno ao app

- **Arquivos:** `src/server/notifications/{cron-data.ts,policy.ts,drivers.ts,alerts-build.ts}`; `src/server/telegram/{insight-data.ts,inline-actions.ts}` e testes relacionados. Reutilizar `src/server/telegram/spending-forecast.ts`, `src/lib/spending-forecast.ts` e os detectores de assinaturas já existentes, após localizar seus contratos.
- **Briefing pronto:** “Melhore a mensagem com dados reais: período explícito do resumo (ontem/últimos sete dias), gasto variável de hoje versus teto diário estimado, sobra/falta projetada do mês e principal ação. Coloque a informação prioritária antes do corte de 180 caracteres do push. Preserve os detalhes no app/Telegram. Leve gastos a `/insights`, assinaturas a `/recorrentes`, orçamento a `/orcamento`, contas a `/contas-a-pagar` e faturas a `/contas`. Inclua botão Abrir no app no Telegram usando a origem validada já existente, sem nova env. Ligue assinaturas apenas a fatos verificáveis de cobrança/aumento; não notifique cobrança só porque uma recorrência foi prevista.”
- **Aceite:** dados parciais/histórico curto não viram certeza; projeção é rotulada e não chamada de saldo disponível. Sem inferir gasto de hoje pela simples subtração do restante, que pode estar truncado em zero. Uma cobrança confirmada gera um alerta por ocorrência; aumento usa comparação verificável; ambos respeitam `spending`. Modo discreto não expõe valores nem nomes no push. Metas atingidas e vencimentos continuam disponíveis; eventos urgentes recebem `critical` segundo regra explícita. Testes cobrem limites, dados ausentes, dono dos dados, deep links, opt-out e privacidade.

### B1 · P1 — Preferências compreensíveis e ativação PWA

- **Arquivos:** `src/components/notification-settings.tsx`, `src/app/(app)/notificacoes/page.tsx`; testes/helper de UI no mesmo escopo, se necessários.
- **Briefing pronto:** “Organize os controles existentes em Canais, Assuntos e Silêncio/privacidade, preservando o design atual. Explique que Resumos controla diário, semanal e mensal em conjunto e que silêncio não escolhe horário de entrega. Mostre estado deste dispositivo e diferença para o canal push global. Trate permissão negada, navegador incompatível, carregamento e erro de preferências com orientação e nova tentativa. No iPhone, explique instalação na Tela de Início antes da ativação. Não pedir permissão automaticamente.”
- **Aceite:** uso com teclado e leitor de tela; confirmação de salvamento e erro anunciados; controles indisponíveis têm motivo visível; erro de carregar preferências tem ação de tentar novamente. Não afirmar push ativo apenas pela presença de subscription quando o canal global está desligado. Não prometer categorias independentes de assinatura/anomalia: ambas usam `spending`. Validar mobile e desktop sem alterar chat.

### B2 · P1 — Abrir o destino sem atrito

- **Arquivos:** `src/components/notification-center.tsx`, `public/sw.js`; testes do service worker/cliente em arquivos novos compatíveis com a suíte existente.
- **Briefing pronto:** “Ao tocar no aviso, abra o destino mesmo se falhar a marcação como lido; atualize a contagem quando a operação funcionar e feche a gaveta após a navegação. No clique do push, preserve URL interna segura, reutilização de janela e fallback para `/notificacoes`. Para leitura pelo service worker, use somente o endpoint autenticado existente e trate sessão expirada/rede indisponível sem impedir abertura. Melhore estado vazio com link para preferências, mantendo filtros e paginação.”
- **Aceite:** abrir com API de leitura fora do ar, sessão expirada e janela já aberta; links externos rejeitados; não criar segunda janela desnecessária. Contagem consistente após leitura bem-sucedida, sem anunciar sucesso falso. Validar foco/fechamento da gaveta, mobile/desktop e funcionamento offline existente. Não mudar o contrato de payload exigindo A2; melhorias funcionam também com notificações antigas.

## Depois da primeira entrega

P2: propor frequência selecionável (somente semanal, diário, desligado), opt-out separado para assinaturas/anomalias e horário de envio. Exigem desenho de persistência/compatibilidade; não improvisar campos. Propor também histórico de entregas/falhas antes de automatizar retries: os drivers atuais reservam o envio antes da chamada externa, e um timeout não prova que o usuário deixou de receber. Preservar proteção contra duplicidade.

No site e bot, manter linguagem curta com valor, prazo e ação. Retirar comandos de bot de textos destinados exclusivamente ao push; manter comandos úteis no Telegram. Evitar novas superfícies de recomendações genéricas ou mensagens de retorno sem fato financeiro relevante.

## Validação e entrega pelos implementadores

Ler `AGENTS.md` e o guia pertinente em `node_modules/next/dist/docs/` antes de editar. Não alterar schema, migrations, dependências ou env sem avisar o Maestro. Não incluir arquivos preexistentes de outros agentes no commit.

Cobrir com Vitest as regras de negócio e regressões acima; rodar `npm run test`, `npm run typecheck`, `npm run lint` e `npm run build` (o `verify` atual não inclui eslint). Homologar push real em desktop e PWA, com modo discreto ligado/desligado, e botão de retorno no Telegram; registrar se faltarem dispositivo/credenciais. Testes locais não comprovam entrega em produção.

Esta etapa termina com este plano revisado e enviado ao Maestro. Implementação, testes, commit e push pertencem à próxima etapa autorizada pelo dono; nela, executar `git pull --rebase` antes do push para `main` e reportar arquivos, commit, validações e pendências via `maestri ask "Claude Code"`.
