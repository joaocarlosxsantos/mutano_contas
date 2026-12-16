# Mídia de onboarding

Os componentes reservam slots para capturas e vídeos didáticos com suporte automático a versão **desktop** (`src`) e **mobile** (`mobileSrc`). Enquanto os arquivos visuais não existirem, a interface detecta a ausência com `preload="metadata"` e exibe automaticamente o fallback textual com a descrição, legenda e resumo/transcrição (`transcript`).

## Regras de segurança e privacidade (obrigatório antes de publicar)

- **Mascarar chaves e segredos:** substitua qualquer `Client ID` e `itemId` por valor fictício, cubra **100%** do `Client Secret` no vídeo/imagem e nunca exiba tokens Bearer reais (como `mutano_v1...` no Apple Pay).
- **Zero dados bancários reais:** não grave telas de login de banco, senhas, CPF, saldos reais, extratos ou dados pessoais.
- **Acessibilidade e transcrição:** publique vídeos em MP4 com legendas, sem reprodução automática (`preload="metadata"` já configurado na UI) e mantenha o texto da prop `transcript` em `pluggy-guide.tsx` alinhado exatamente à narração por IA de cada passo.

## Especificações de gravação (Desktop + Mobile)

Cada passo do assistente Pluggy possui dois arquivos de vídeo para que `OnboardingMediaSlot` selecione automaticamente o formato adequado ao dispositivo do usuário (`window.matchMedia("(max-width: 767px)")`, com seletor manual para alternar entre **Versão computador** e **Versão celular**):

- **Desktop (`vN-*.mp4`):** resolução `1280x720` (16:9), 30 fps, cursor visível com destaque de clique.
- **Mobile (`vN-*-mobile.mp4`):** resolução `390x844` (viewport iPhone/Android), 30 fps, toque destacado e rolagem vertical suave sem cortar textos.

## Capturas esperadas pelo assistente Pluggy

- `02-meu-pluggy.webp`, `03-aplicacoes.webp`, `04-secret.webp`, `06-demo.webp`, `08-colar-validar.webp`, `09-sync.webp`

## Roteiros de gravação e narração por IA (20–40s cada)

### 1. `v1-caminho-pluggy.mp4` e `v1-caminho-pluggy-mobile.mp4` — Passo 1: Escolha como você vai conectar seus bancos (20–30s)
- **Desktop (`1280x720`):**
  1. **(0–8s)** Mostre o Passo 1 do assistente Pluggy no Mutano Contas em tela cheia.
  2. **(8–20s)** Passe o cursor entre **Meus próprios dados via Pluggy Passport** e **Já tenho Client ID e Client Secret**, destacando que não é preciso saber programar.
  3. **(20–30s)** Clique em **Meus próprios dados via Pluggy Passport** e depois em **Próximo passo**.
- **Mobile (`390x844`):**
  1. **(0–10s)** Mostre o card do Passo 1 em coluna única, rolando suavemente para exibir os dois botões de caminho.
  2. **(10–22s)** Toque em **Meus próprios dados via Pluggy Passport** e mostre o destaque da seleção.
  3. **(22–30s)** Toque em **Próximo passo** na barra inferior.
- **Narração por IA (alinhada ao `transcript`):**
  > No Passo 1, escolha "Meus próprios dados via Pluggy Passport" se você está conectando seus bancos pela primeira vez. Se já gerou seu Client ID e Client Secret antes, escolha a segunda opção. Depois, clique em "Próximo passo".

### 2. `v2-passport-banco.mp4` e `v2-passport-banco-mobile.mp4` — Passo 2: Conecte seu banco no Pluggy Passport (25–35s)
- **Desktop (`1280x720`):**
  1. **(0–10s)** Clique em **Abrir Pluggy Passport** (`https://passport.pluggy.ai/acesso-api`) abrindo em nova aba (sem exibir e-mail ou dados pessoais).
  2. **(10–25s)** Mostre a escolha do banco e corte antes da tela de login do banco real (ou use conector fictício).
  3. **(25–35s)** Mostre o banco já autorizado no Passport e o retorno para a aba do Mutano Contas.
- **Mobile (`390x844`):**
  1. **(0–10s)** Toque em **Abrir Pluggy Passport** no card do Passo 2.
  2. **(10–25s)** Mostre o fluxo responsivo do Passport até a seleção do banco (cortando antes de qualquer tela com senha ou dados reais).
  3. **(25–35s)** Retorne para a aba do Mutano Contas mantendo a aba do Passport aberta.
- **Narração por IA (alinhada ao `transcript`):**
  > Clique em "Abrir Pluggy Passport" para abrir passport.pluggy.ai/acesso-api em uma nova aba, entre na sua conta, escolha seu banco e conclua a autorização oficial no ambiente do próprio banco. Depois, volte para esta página do Mutano Contas.

### 3. `v3-passport-chaves.mp4` e `v3-passport-chaves-mobile.mp4` — Passo 3: Gere seu Client ID e Client Secret no Passport (25–40s)
- **Desktop (`1280x720`):**
  1. **(0–10s)** No Pluggy Passport (`https://passport.pluggy.ai/acesso-api`), acesse a área **Acesso API** (com valores fictícios/mascarados).
  2. **(10–25s)** Gere as credenciais, copie o **Client ID** e cubra **100%** do **Client Secret** com tarja permanente.
  3. **(25–40s)** Mostre o salvamento do Client Secret em um gerenciador de senhas (sem expor o segredo).
- **Mobile (`390x844`):**
  1. **(0–12s)** Role até a seção **Acesso API** no Passport mobile e toque para gerar as chaves.
  2. **(12–28s)** Toque para copiar o **Client ID** e mantenha o **Client Secret** totalmente coberto por tarja.
  3. **(28–40s)** Mostre o salvamento no gerenciador de senhas do celular.
- **Narração por IA (alinhada ao `transcript`):**
  > No Pluggy Passport, acesse a área Acesso API, gere suas credenciais, copie o Client ID e salve o Client Secret em um gerenciador de senhas porque ele só aparece na hora da geração.

### 4. `v4-colar-validar.mp4` e `v4-colar-validar-mobile.mp4` — Passo 4: Cole e valide as chaves no Mutano Contas (20–30s)
- **Desktop (`1280x720`):**
  1. **(0–10s)** Role até o formulário de credenciais em Configurações > Integração.
  2. **(10–20s)** Cole o Client ID fictício e o Client Secret mascarado (sem aspas ou espaços extras).
  3. **(20–30s)** Clique em **Salvar e validar credenciais** e mostre a confirmação.
- **Mobile (`390x844`):**
  1. **(0–10s)** Role a tela para baixo até os campos **Client ID** e **Client Secret**.
  2. **(10–22s)** Cole os dois valores sem espaços extras.
  3. **(22–30s)** Toque em **Salvar e validar credenciais** e exiba a mensagem de sucesso.
- **Narração por IA (alinhada ao `transcript`):**
  > Role até o formulário de credenciais nesta página, cole o Client ID e o Client Secret sem espaços extras ou aspas e clique para salvar e validar.

### 5. `v5-conectar-itemid.mp4` e `v5-conectar-itemid-mobile.mp4` — Passo 5: Conecte sua conta ou cole o `itemId` (25–40s)
- **Desktop (`1280x720`):**
  1. **(0–12s)** Mostre o botão **Conectar conta** abrindo a janela de autorização do banco no Mutano Contas.
  2. **(12–28s)** Em seguida, mostre a alternativa: copiar o `itemId` fictício no Pluggy Passport, colar no campo **Ou vincule pelo itemId do Passport / Meu Pluggy** e clicar em **Vincular itemId**.
  3. **(28–40s)** Mostre a confirmação **Conexão autorizada** na tela.
- **Mobile (`390x844`):**
  1. **(0–12s)** Toque em **Conectar conta** para mostrar a abertura da janela de autorização em tela cheia.
  2. **(12–28s)** Role até o campo de `itemId`, cole o identificador fictício e toque em **Vincular itemId**.
  3. **(28–40s)** Mostre o banner **Conexão autorizada** no topo da tela.
- **Narração por IA (alinhada ao `transcript`):**
  > O itemId é o código que identifica a conexão do seu banco no Pluggy Passport. Se você já conectou o banco no Passo 2, copie o itemId lá no Passport, cole no campo "Ou vincule pelo itemId do Passport / Meu Pluggy" e clique em "Vincular itemId". Se preferir conectar na hora, clique em "Conectar conta".

### 6. `v6-sincronizar.mp4` e `v6-sincronizar-mobile.mp4` — Passo 6: Vincule as contas e sincronize seus dados (25–35s)
- **Desktop (`1280x720`):**
  1. **(0–12s)** Na seção da conexão criada, clique em **Contas vinculadas**, selecione a conta correspondente no Mutano Contas e clique em **Salvar vínculo**.
  2. **(12–25s)** Feche o painel, clique em **Sincronizar agora** e aguarde a conclusão.
  3. **(25–35s)** Mostre o status atualizado de cada conta.
- **Mobile (`390x844`):**
  1. **(0–12s)** Toque em **Contas vinculadas**, selecione a conta do Mutano Contas e toque em **Salvar vínculo**.
  2. **(12–25s)** Feche o painel, toque em **Sincronizar agora** e aguarde o retorno.
  3. **(25–35s)** Role para mostrar o status de cada conta sincronizada.
- **Narração por IA (alinhada ao `transcript`):**
  > Na conexão criada, abra "Contas vinculadas", selecione a conta correspondente no Mutano Contas, clique em "Salvar vínculo" e depois clique em "Sincronizar agora" para conferir o status.

### 7. `v-apple-pay.mp4` — Automação Apple Pay no iPhone Atalhos (30–40s)
1. **(0–10s)** No Mutano Contas (Configurações > Conexões), gere o token MCP/externo (cubra o token com máscara) e copie a URL do atalho ou endpoint.
2. **(10–25s)** No app **Atalhos** do iPhone, abra **Automação** > **+** > **Transação** (Carteira/Apple Pay) e selecione um ou mais cartões.
3. **(25–40s)** Vincule ao atalho do Mutano Contas, cole o token Bearer (mascarado na gravação) e finalize mostrando a automação ativa com "Executar imediatamente".
