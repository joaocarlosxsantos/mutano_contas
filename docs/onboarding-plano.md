# Onboarding: jornada, tour e assistente Pluggy

Auditoria de código e fontes oficiais em **14/11/2026**. Entrega: **somente auditoria e plano**; sem implementação, migration, dependência ou env. As telas autenticadas externas ainda precisam ser conferidas pelo dono nas capturas.

## 1. O que existe hoje

- **Cadastro e calibração:** `/cadastro` → `registerAction` em `src/server/actions/auth.ts` cria categorias e contas iniciais e redireciona a `/onboarding`. `src/app/onboarding/{page.tsx,onboarding-form.tsx}` mostra “Passo 1 de 1”: modo, renda, reserva e percentual a guardar. `completeOnboarding` em `src/server/actions/settings.ts` salva modo e `users.onboardedAt`, depois abre `/painel`. `src/app/(app)/layout.tsx` exige esse marcador; não é hoje uma etapa pulável.
- **Checklist parcial:** `src/app/(app)/painel/onboarding-card.tsx` mostra conta e movimentação; `getOnboardingChecklist` em `src/server/queries.ts` deduz dois booleanos do banco. Some quando ambos existem. Não salva pausas, passo atual ou dispensas; contas geradas no cadastro já podem satisfazer o primeiro item. No híbrido, o CTA privilegia lançamento manual, não a integração.
- **Integração:** `/configuracoes/integracao`, em `src/app/(app)/configuracoes/integracao/{page.tsx,panel.tsx,pluggy-guide.tsx}`, já tem guia estático de cinco passos, formulário, validação real, widget Pluggy Connect, conexões, sincronização e resumo por conta. O guia não é wizard retomável; não explica o caminho MeuPluggy, secret mostrado uma única vez nem como recuperar-se de cada erro. Não há mídia didática nele.
- **Segurança existente:** `src/server/actions/open-finance.ts` autentica o dono, verifica capacidade do modo, valida credenciais via Pluggy antes de gravar e limita tentativas. `src/server/open-finance/crypto.ts` usa AES-256-GCM, chave `APP_ENCRYPTION_KEY` já existente e vínculo criptográfico a usuário/finalidade. O setup devolve Client ID mascarado, não secret. `connectPluggyItem` exige `item.clientUserId === userId`; sucesso dessa action não comprova sucesso do sync inicial, cujo erro pode ser absorvido.
- **Peças da jornada, ainda separadas:** categorias em `/configuracoes`, orçamento em `/orcamento`, notificações em `/notificacoes`, vínculo Telegram em `/configuracoes`, chat no layout e resumo financeiro em `/painel`; resumos automáticos em `src/server/notifications/cron-data.ts`. **Não encontrei tour das seções nem trilha unificada de sete etapas, retomável e reabrível.**

## 2. Trilha proposta: sete etapas com progresso salvo

Mostrar no painel “4 de 7 concluídos”, próximo passo e **um CTA principal por etapa**. Voltar e Pular por enquanto são ações secundárias. Separar `pendente`, `em_andamento`, `concluido`, `pulado` e `nao_aplicavel`; pular não vira conclusão falsa. Mostrar quantidade pulada e total aplicável (manual pode mostrar “4 de 5 aplicáveis; 2 não se aplicam”). Não bloquear o uso do app por recusa de push/Telegram ou falta de dados bancários.

| Etapa | Já existe | Critério real de conclusão / CTA proposto |
| --- | --- | --- |
| 1. Cadastro | Conta, categorias e contas iniciais; login e redirect | Usuário autenticado criado; “Continuar configuração”. Cadastro não pode ser pulado para acessar dados privados; visitantes podem sair e voltar ao formulário. Não salvar senha em rascunho. |
| 2. Escolher modo | Manual/híbrido/integração total persistidos; calibração | Escolha confirmada; “Salvar meu modo”. Para pular calibração, permitir entrar sem renda informada, sem inventar valor e sem romper a guarda de `onboardedAt`; definir esse comportamento em A1. |
| 3. Preparar Pluggy | Guia e credenciais validadas | Híbrido/total: credenciais válidas salvas; “Configurar minha conexão”. Manual: não aplicável, sem empurrar integração. |
| 4. Primeiros dados | Widget, vínculo, sync e entrada/importação manual | Híbrido/total: conexão e conta vinculadas, resultado do sync confirmado, inclusive sucesso sem transações; “Conectar e sincronizar”. Manual: primeira movimentação/importação, CTA “Adicionar primeiro lançamento”. Não exigir repetir consentimento de conexão já existente. |
| 5. Categorias e orçamento | Categorias padrão e telas próprias | Revisão explicitamente confirmada e orçamento criado, ou escolha consciente de adiar; “Revisar meu orçamento”. Categorias padrão sozinhas não provam revisão. |
| 6. Notificações, Telegram e chat | Preferências, inscrição push, vínculo Telegram e chat | Subitens opcionais: decidir canais/assuntos; vincular Telegram se quiser; conhecer chat sem enviar mensagem forçada. “Escolher meus avisos”. Recusa é decisão válida, não ativação; exibir subestado de cada opção e permitir retomar. |
| 7. Primeiro resumo | Painel e resumos agendados | Usuário abre resumo contextualizado com dados reais e período, ou vê estado vazio honesto com próximo passo; “Ver meu primeiro resumo”. Visualização do painel não significa que push/Telegram foi entregue; não esperar o cron de amanhã nem disparar notificações para concluir. |

Persistir por usuário versão da trilha, decisões e passo atual; retomar após logout e em outro dispositivo. Derivar fatos financeiros do servidor; não duplicar segredos no estado. Mudança de modo recalcula aplicabilidade sem apagar histórico. **Lacuna:** `onboardedAt` sozinho não representa esses estados. A1 deve propor persistência mínima ao Maestro; não executar migration sem aviso/aprovação. `localStorage` pode auxiliar a UI, mas não satisfaz persistência entre dispositivos nem isolamento por conta sozinho.

### Tour das seções, separado da trilha

Apresentar uma vez a oferta “Conhecer o app”; aceitar, pular e pausar persistem sem abrir modal a cada visita. Ao aceitar, guiar por Visão geral (`/painel`, `/insights`), Movimentações (`/lancamentos`, `/contas`, `/recorrentes`, `/importar`), Planejamento (`/contas-a-pagar`, `/orcamento`, `/metas`, `/dividas`, `/projecoes`), Integração e Configurações/notificações/Telegram. Reutilizar a lista e permissões de `src/components/navigation-model.ts` e `src/lib/usage-profile.ts`; não mostrar rota proibida ao modo. Em cada parada: para que serve, um exemplo e uma ação; opção de explorar subseções depois. No mobile, explicar o menu Mais. Não obrigar a percorrer tudo para concluir a trilha. Configurações deve oferecer “Retomar primeiros passos” e “Rever tour”, sem zerar dados, consentimentos ou preferências. Pausar retoma a parada; concluir/dispensar não reabre automaticamente.

## 3. Assistente Pluggy didático

### Caminhos e fatos oficiais

**Uso pessoal:** o guia distingue MeuPluggy (próprios dados) da aplicação comercial para terceiros. Para conectar no Dashboard: Aplicações → aplicação → Demo → Conectar Conta → MeuPluggy; se a seleção for personalizada, habilitar MeuPluggy em Customização → Conectores, grupo Pessoal/Direct Connectors. Se pedir nova autorização do banco nesse momento, conferir o conector escolhido. Cada banco precisa da autorização inicial no Meu Pluggy. [Guia oficial de uso pessoal](https://docs.pluggy.ai/pt/docs/guides/meu-pluggy-personal-use).

O portal confirma acesso pessoal gratuito, sem diligência empresarial; o item espelha atualizações diárias do Meu Pluggy. `nextAutoSyncAt=null` não significa defeito. Listagem `GET /v2/items` não está disponível para esse caminho: guardar IDs na criação, sem tentar contornar um 403. [Meu Pluggy: guia de API](https://meu.pluggy.ai/api-guide).

**Credenciais:** criar conta/aplicação no [Dashboard](https://dashboard.pluggy.ai); copiar Client ID da aplicação. Secret aparece apenas na geração; se perdido, um Owner/Admin pode gerar outro, invalidando o anterior. O wizard deve avisar sobre outras integrações antes de orientar rotação. [Guia oficial do Dashboard](https://docs.pluggy.ai/pt/docs/guides/dashboard-connectors). Aplicações novas começam em Sandbox; não prometer bancos reais só por criar credenciais. [Início rápido](https://docs.pluggy.ai/pt/docs/quickstart).

**Decisão do dono antes de publicar:** o app atende uso estritamente pessoal ou um produto com dados de terceiros? Não generalizar o texto atual “gratuito até 5 contas” para qualquer cliente. A modalidade de licença/acesso precisa corresponder ao uso; não converter automaticamente usuário pessoal em aplicação comercial.

### Telas do wizard (uma tarefa por tela)

1. **Escolher caminho:** “Meus próprios dados via Meu Pluggy” ou “Já tenho aplicação habilitada”. Explicar consentimento bancário versus credenciais de desenvolvedor; não confundir nenhum deles com senha do Mutano. Manual não recebe esse wizard; híbrido/total podem adiar e retomar.
2. **Preparar a conta externa:** pessoal: abrir Meu Pluggy, cadastrar/entrar, conectar banco e concluir autorização lá; voltar ao Mutano. Aplicação habilitada: seguir direto ao Dashboard. Instruções numeradas, checklist, print e vídeo opcionais.
3. **Obter o par da aplicação:** abrir Dashboard com a conta correspondente, Aplicações → aplicação ou criar aplicação; copiar Client ID e armazenar o secret exibido na geração em gerenciador seguro. A tela avisa antes de fechar o diálogo externo. Não dizer “revele o secret antigo”.
4. **Colar e validar no Mutano:** campos separados “Client ID” e “Client Secret”, dica “cole somente o valor, sem aspas nem CLIENT_SECRET=”. Secret mascarado; botão “Validar e salvar”. Validar no servidor; não tratar formato parecido com UUID como prova de validade. Ao voltar, mostrar apenas “Credenciais salvas” e ID mascarado; limpar o secret digitado após sucesso/fechamento.
5. **Criar/usar conexão:** preferir widget existente do Mutano, que gera token no servidor e recebe `item.id`; pessoal seleciona MeuPluggy e aplicação habilitada segue os conectores autorizados. O tutorial externo pode demonstrar o caminho Demo oficial, mas importar item criado lá exige o contrato seguro descrito em A2; não pedir ao usuário que burle a checagem `clientUserId`. Não confundir `itemId`, Client ID, apiKey e connectToken.
6. **Conferir e sincronizar:** selecionar contas/destino e período de importação usando recursos existentes; separar “conexão autorizada”, “dados sendo preparados”, “sincronização local concluída” e “sem movimentações no período”. Mostrar resultado e CTA “Revisar categorias e orçamento”; não festejar sucesso apenas porque o widget fechou.

Autenticação e leitura de dados ficam no servidor; frontend do widget recebe somente Connect Token limitado (30 min), enquanto API Key dura 2 h. O usuário não precisa gerar/copiar esses tokens manualmente. [Autenticação do widget](https://docs.pluggy.ai/pt/docs/connect-widget/authentication).

**Erros com uma ação clara:** campo vazio/aspas/prefixo → revisar campo; `CLIENT_KEYS_UNAUTHORIZED` → conferir par/ambiente; `CLIENT_DISABLED` → verificar aplicação; 429 → aguardar, sem loop; rede/5xx → tentar depois; token expirado → reabrir widget; `LOGIN_ERROR`/`INVALID_CREDENTIALS` → corrigir acesso no fluxo oficial; `WAITING_USER_INPUT` → concluir solicitação do banco; `OUTDATED` → informar instabilidade. Não confundir “nenhuma transação” com autorização válida: conferir estado/consentimento. Fontes: [autenticação e erros de credenciais](https://docs.pluggy.ai/pt/reference/authentication), [erros das conexões](https://docs.pluggy.ai/pt/docs/connections/errors-validations).

**Segurança:** entrada digitada existe transitoriamente no formulário, mas secret não pode voltar em props/resposta, URL, analytics, logs, armazenamento do navegador, chat, Telegram ou estado da trilha. Reutilizar criptografia existente por usuário; nunca preencher secret salvo para edição. Instruções de senha bancária apenas no ambiente oficial do banco/Pluggy. Capturas usam conta de demonstração e dados fictícios; ocultação deve estar aplicada no arquivo final, não só em camada visual.

## 4. Prints e vídeos que o dono precisa produzir

Cada imagem: nome abaixo, número da ação, seta no controle, legenda e texto alternativo; anotar data, idioma e modalidade. Revisar rótulos na conta autenticada antes de publicar. Reservar `public/onboarding/` para os arquivos aprovados e fallback textual quando a mídia faltar; nenhuma imagem ou vídeo precisa conter secret real.

| Arquivo proposto | Roteiro da captura |
| --- | --- |
| `01-modos.webp` | Mutano, três modos; destacar diferença entre entrada manual e banco, CTA Salvar. |
| `02-meu-pluggy.webp` | Meu Pluggy, entrada e ação de conectar banco; esconder email/CPF/saldos e não capturar autenticação bancária. |
| `03-aplicacoes.webp` | Dashboard → Aplicações; apontar seleção/criação e onde fica Client ID, com valor fictício. |
| `04-secret.webp` | Diálogo de geração, botões de copiar/confirmar armazenamento e aviso de exibição única; secret inteiramente substituído por máscara permanente. Não rotacionar credencial de produção só para gravar. |
| `05-conectores.webp` | Customização → Conectores; busca MeuPluggy, Pessoal → Direct Connectors e interruptor, se modo personalizado. |
| `06-demo.webp` | Aplicações → aplicação → Demo; apontar Conectar Conta e seleção MeuPluggy; legenda distingue banco direto e Sandbox. |
| `07-item.webp` | Demo → Itens Conectados → detalhe; apontar copiar itemId com ID fictício; usar somente se o fallback de importação for aprovado. |
| `08-colar-validar.webp` | Mutano, campos e botão Validar e salvar; ID fictício, secret mascarado e estado de sucesso sem valor. |
| `09-sync.webp` | Mutano, vínculo das contas/período, preparação, sucesso e exemplo de erro sem dados pessoais; três quadros ou imagens separadas. |
| `10-primeiro-resumo.webp` | Checklist, categorias/orçamento, escolha de canais e resumo com dados fictícios; não mostrar tokens de vínculo Telegram. |

**Vídeos com legendas/transcrição, reprodução sob demanda:** V1 (2–3 min), escolher modo → trilha → adiar/retomar; V2 (4–6 min), Meu Pluggy → Dashboard/aplicação → geração segura → MeuPluggy → Mutano → sync; V3 (1–2 min), categorias/orçamento → escolher canais/Telegram → primeiro resumo. Cortar autenticação e cópia real de segredos; usar zoom nos controles, indicação “abra esta página em outra aba” e capítulos por tela. Sem autoplay ou dependência do vídeo para conseguir continuar. O dono deve também conferir uma execução em celular, especialmente a ida ao app do banco e a volta ao Mutano.

## 5. Tarefas independentes para despacho

**A — lógica/estado/validação (`src/lib` e servidor).**

- **Arquivos:** novos `src/lib/onboarding.ts`, `src/server/onboarding.ts`, `src/server/actions/onboarding.ts` e testes; existentes `src/server/actions/{settings.ts,usage-profile.ts,open-finance.ts}`, `src/server/open-finance/{schemas.ts,sync.ts}`, `src/server/queries.ts` apenas no checklist. Schema somente mediante autorização separada.
- **A1 / briefing:** “Defina catálogo/versionamento e estados da trilha de sete passos e do tour; derive conclusões de fatos do dono autenticado, separe decisão de ativação de canal e suporte pular/retomar/mudar modo. Proponha ao Maestro a persistência necessária antes de migration. Exporte contratos tipados para B, sem segredos. Não usar onboardedAt como booleano de todos os passos.”
- **A2 / briefing:** “Reutilize validação Pluggy e AES-GCM; limite/valide entradas sem regex arbitrária de UUID, com erros seguros. Diferencie conexão de sync concluído. Verifique widget com MeuPluggy e o caso de múltiplos bancos/IDs. O item da Demo pode não ter clientUserId do Mutano: proponha importação segura com credenciais próprias e checagens de autorização ao Maestro antes de expor esse fallback; nunca remova a proteção atual para fazer funcionar.”
- **Aceite:** testes de isolamento entre usuários, estados persistidos/relogin/outro dispositivo, modo e aplicabilidade, dispensar versus concluir, atualização de versão sem reabrir à força; sucesso/falha/parcial/zero transações no sync; secret ausente de saídas e rascunhos, par inválido não substitui credenciais válidas, item alheio rejeitado, limites e erros tratados. Manual segue utilizável sem renda/integração forçadas após a nova opção de adiar ser implementada.

**B — UI/conteúdo (sem editar servidor ou arquivos internos do chat).**

- **Arquivos:** `src/app/onboarding/{page.tsx,onboarding-form.tsx}`, `src/app/(app)/painel/{page.tsx,onboarding-card.tsx}`, `src/app/(app)/configuracoes/page.tsx`, `src/app/(app)/configuracoes/integracao/{panel.tsx,pluggy-guide.tsx}`; novos `src/components/onboarding/{journey-checklist.tsx,section-tour.tsx}` e catálogo de conteúdo/mídia; âncoras pontuais em `sidebar.tsx`, `bottom-nav.tsx`, `navigation-sections.tsx` e layout, coordenadas com o Maestro. `public/onboarding/` recebe somente mídia aprovada.
- **B1 / briefing:** “Monte checklist e tour conforme contratos A1, usando dados simulados tipados enquanto A trabalha, preservando design e permissões de navegação. Um CTA principal por passo, pular/retomar, progresso honesto e reabertura em Configurações; sem forçar tour ou canais. Oriente Telegram/chat por links ou pontos de entrada existentes, sem editar sua implementação.”
- **B2 / briefing:** “Transforme o guia estático em wizard numerado com os dois caminhos acima, instruções exatas de copiar/colar, erros acionáveis e slots de print/vídeo com fallback textual. Preserve validação server-side e privacidade. Não publique caminho de importação de item externo antes de A2; use widget existente como integração principal.”
- **Aceite:** celular/desktop, teclado/Escape, foco retorna ao gatilho, leitor de tela anuncia passo/progresso/erro, movimento reduzido; tour encontra âncoras após navegação e tem alternativa quando elemento não existe. Retomar após ida ao Dashboard não exige repetir o fluxo, secret não é salvo em navegador; mídia ausente não bloqueia. Manual/híbrido/total têm CTAs corretos. Confirmar clareza com pessoa sem experiência em API.

**Ordem e limites:** B pode produzir conteúdo/componentes isolados em paralelo a A; integração final depende do contrato de estado e decisão de persistência. Nenhuma migration/deps/env autorizada nesta auditoria; necessidade deve ser descrita ao Maestro antes da implementação. Reutilizar componentes atuais; ler o guia Next local pertinente antes de codificar. Na implementação: Vitest + tsc + eslint + build e ensaio das três jornadas; publicar mídia somente após conferência do dono. Este plano não executou essas verificações nem alterou código.
