# Mídia de onboarding

Os componentes reservam slots para capturas e vídeos didáticos. Os arquivos visuais ainda não foram fornecidos; enquanto não existirem, a interface mostra um fallback textual com a descrição e a legenda.

## Regras de segurança e privacidade (obrigatório antes de publicar)

- **Mascarar chaves e segredos:** substitua qualquer `Client ID` por valor fictício, cubra **100%** do `Client Secret` no vídeo/imagem e nunca exiba tokens Bearer reais (como `mutano_v1...` no Apple Pay).
- **Zero dados bancários reais:** não grave telas de login de banco, senhas, CPF, saldos reais, extratos ou dados pessoais.
- **Acessibilidade:** publique vídeos em MP4 com legendas, transcrição e sem reprodução automática (`preload="none"` já configurado na UI).

## Capturas esperadas pelo assistente Pluggy

- `02-meu-pluggy.webp`, `03-aplicacoes.webp`, `04-secret.webp`, `06-demo.webp`, `08-colar-validar.webp`, `09-sync.webp`

## Roteiros de gravação dos vídeos (20–40s cada)

### 1. `v1-caminho-pluggy.mp4` — Escolha do caminho (20–30s)
1. **(0–8s)** Mostre o Passo 1 do assistente Pluggy no Mutano Contas.
2. **(8–20s)** Passe o cursor entre "Meus próprios dados via Meu Pluggy" e "Já tenho uma aplicação habilitada", explicando em legenda rápida a diferença entre painel pessoal e aplicação já existente.
3. **(20–30s)** Clique em "Meus próprios dados via Meu Pluggy" e depois em "Próximo passo".

### 2. `v2-meu-pluggy.mp4` — Preparar o Meu Pluggy (25–35s)
1. **(0–10s)** Mostre a abertura do Meu Pluggy em uma nova aba (sem exibir e-mail ou dados pessoais).
2. **(10–25s)** Mostre o botão de adicionar banco e corte antes da tela de login do banco real (ou use conector fictício/Sandbox).
3. **(25–35s)** Mostre o banco já listado como autorizado e o retorno para a aba do Mutano Contas.

### 3. `v3-aplicacao-chaves.mp4` — Client ID e Client Secret (25–40s)
1. **(0–10s)** No Dashboard Pluggy, clique em **Applications** e abra a aplicação (com nome e Client ID fictícios/mascarados).
2. **(10–25s)** Clique para copiar o **Client ID** e clique para gerar o **Client Secret** (mantenha o valor do secret coberto por tarja permanente).
3. **(25–40s)** Mostre o salvamento em um gerenciador de senhas (sem mostrar o texto do segredo) e reforce que ele só aparece na geração.

### 4. `v4-colar-validar.mp4` — Colar e validar chaves no Mutano Contas (20–30s)
1. **(0–10s)** Role até o formulário de credenciais Pluggy em Configurações > Conexões.
2. **(10–20s)** Cole o Client ID fictício e o Client Secret mascarado (sem aspas, espaços ou prefixos como `CLIENT_SECRET=`).
3. **(20–30s)** Clique em salvar/validar e mostre a confirmação de chaves validadas.

### 5. `v5-widget-conectar.mp4` — Conectar pelo Widget do Mutano (25–40s)
1. **(0–10s)** Clique no botão de conectar banco no Mutano Contas para abrir o Widget da Pluggy.
2. **(10–25s)** Selecione o conector **MeuPluggy** (ou banco Sandbox fictício) dentro do Widget.
3. **(25–40s)** Conclua a etapa até aparecer "Conexão autorizada" no Mutano Contas (sem gravar senha bancária).

### 6. `v6-sincronizar.mp4` — Vincular contas e sincronizar (25–35s)
1. **(0–12s)** Selecione a conexão criada e vincule a conta do banco fictícia à conta correspondente do Mutano Contas.
2. **(12–25s)** Clique em **Sincronizar agora** e aguarde o indicador de conclusão.
3. **(25–35s)** Mostre o status atualizado da conta e o acesso rápido a categorias/lançamentos.

### 7. `v-apple-pay.mp4` — Automação Apple Pay no iPhone Atalhos (30–40s)
1. **(0–10s)** No Mutano Contas (Configurações > Conexões), gere o token MCP/externo (cubra o token com máscara) e copie a URL do atalho ou endpoint.
2. **(10–25s)** No app **Atalhos** do iPhone, abra **Automação** > **+** > **Transação** (Carteira/Apple Pay) e selecione um ou mais cartões.
3. **(25–40s)** Vincule ao atalho do Mutano Contas, cole o token Bearer (mascarado na gravação) e finalize mostrando a automação ativa com "Executar imediatamente".
