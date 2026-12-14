# Mídia de onboarding

Os componentes reservam slots para capturas e vídeos didáticos. Os arquivos visuais ainda não foram fornecidos; enquanto não existirem, a interface detecta a ausência com `preload="metadata"` e exibe automaticamente o fallback textual com a descrição, legenda e resumo/transcrição (`transcript`).

## Regras de segurança e privacidade (obrigatório antes de publicar)

- **Mascarar chaves e segredos:** substitua qualquer `Client ID` por valor fictício, cubra **100%** do `Client Secret` no vídeo/imagem e nunca exiba tokens Bearer reais (como `mutano_v1...` no Apple Pay).
- **Zero dados bancários reais:** não grave telas de login de banco, senhas, CPF, saldos reais, extratos ou dados pessoais.
- **Acessibilidade e transcrição:** publique vídeos em MP4 com legendas, sem reprodução automática (`preload="metadata"` já configurado na UI) e mantenha o texto da prop `transcript` em `pluggy-guide.tsx` alinhado ao áudio/legendas do vídeo.

## Capturas esperadas pelo assistente Pluggy

- `02-meu-pluggy.webp`, `03-aplicacoes.webp`, `04-secret.webp`, `06-demo.webp`, `08-colar-validar.webp`, `09-sync.webp`

## Roteiros de gravação dos vídeos (20–40s cada)

### 1. `v1-caminho-pluggy.mp4` — Passo 1: Escolha como você vai conectar seus bancos (20–30s)
1. **(0–8s)** Mostre o Passo 1 do assistente Pluggy no Mutano Contas.
2. **(8–20s)** Passe o cursor entre "Meus próprios dados via Meu Pluggy" e "Já tenho uma aplicação habilitada", explicando a diferença entre painel pessoal e aplicação já existente.
3. **(20–30s)** Clique em "Meus próprios dados via Meu Pluggy" e depois em "Próximo passo".
4. **Transcrição na UI:** bate com o resumo do Passo 1 (`transcript` de `v1-caminho-pluggy.mp4`).

### 2. `v2-meu-pluggy.mp4` — Passo 2: Prepare seu acesso na Pluggy (25–35s)
1. **(0–10s)** Mostre o botão **Abrir Meu Pluggy** (`https://meu.pluggy.ai`) abrindo o Meu Pluggy em uma nova aba (sem exibir e-mail ou dados pessoais).
2. **(10–25s)** Mostre a escolha do banco e corte antes da tela de login do banco real (ou use conector fictício em ambiente de teste).
3. **(25–35s)** Mostre o banco já autorizado e o retorno para a aba do Mutano Contas.
4. **Transcrição na UI:** bate com o resumo do Passo 2 (`transcript` de `v2-meu-pluggy.mp4`).

### 3. `v3-aplicacao-chaves.mp4` — Passo 3: Copie o Client ID e gere o Client Secret (25–40s)
1. **(0–10s)** No Dashboard Pluggy (`https://dashboard.pluggy.ai`), abra **Applications** e clique na aplicação (com nome e Client ID fictícios/mascarados).
2. **(10–25s)** Copie o **Client ID** e clique para gerar o **Client Secret** (mantenha o valor do secret coberto por tarja permanente).
3. **(25–40s)** Mostre o salvamento em um gerenciador de senhas (sem mostrar o texto do segredo) e reforce que ele só aparece na geração.
4. **Transcrição na UI:** bate com o resumo do Passo 3 (`transcript` de `v3-aplicacao-chaves.mp4`).

### 4. `v4-colar-validar.mp4` — Passo 4: Cole e valide as chaves no Mutano Contas (20–30s)
1. **(0–10s)** Role até o formulário de credenciais Pluggy em Configurações > Conexões.
2. **(10–20s)** Cole o Client ID fictício e o Client Secret mascarado (sem aspas, espaços extras ou palavras antes do código).
3. **(20–30s)** Clique em salvar/validar e mostre a confirmação de chaves validadas.
4. **Transcrição na UI:** bate com o resumo do Passo 4 (`transcript` de `v4-colar-validar.mp4`).

### 5. `v5-widget-conectar.mp4` — Passo 5: Conecte seus bancos pela janela de autorização do banco (25–40s)
1. **(0–10s)** Clique no botão de conectar conta no Mutano Contas para abrir a janela de autorização do banco.
2. **(10–25s)** Selecione o conector **MeuPluggy** (ou banco fictício em ambiente de teste) dentro dessa janela.
3. **(25–40s)** Conclua a etapa até aparecer "Conexão autorizada" no Mutano Contas (sem gravar senha bancária).
4. **Transcrição na UI:** bate com o resumo do Passo 5 (`transcript` de `v5-widget-conectar.mp4`).

### 6. `v6-sincronizar.mp4` — Passo 6: Vincule as contas e sincronize seus dados (25–35s)
1. **(0–12s)** Selecione a conexão criada e vincule a conta do banco fictícia à conta correspondente do Mutano Contas.
2. **(12–25s)** Clique em **Sincronizar agora** e aguarde a conclusão.
3. **(25–35s)** Mostre o status atualizado de cada conta e o acesso rápido a categorias e orçamentos.
4. **Transcrição na UI:** bate com o resumo do Passo 6 (`transcript` de `v6-sincronizar.mp4`).

### 7. `v-apple-pay.mp4` — Automação Apple Pay no iPhone Atalhos (30–40s)
1. **(0–10s)** No Mutano Contas (Configurações > Conexões), gere o token MCP/externo (cubra o token com máscara) e copie a URL do atalho ou endpoint.
2. **(10–25s)** No app **Atalhos** do iPhone, abra **Automação** > **+** > **Transação** (Carteira/Apple Pay) e selecione um ou mais cartões.
3. **(25–40s)** Vincule ao atalho do Mutano Contas, cole o token Bearer (mascarado na gravação) e finalize mostrando a automação ativa com "Executar imediatamente".
