# Ingestão automática do Apple Pay (iPhone Atalhos)

Este guia mostra como enviar automaticamente suas compras do **Apple Pay** no iPhone para o Financeiro, sem duplicar lançamentos quando o **Pluggy (Open Finance)** sincronizar depois.

---

## 1. Gerar o Bearer token no site

1. Acesse o sistema em [https://mutanocontas.vercel.app](https://mutanocontas.vercel.app) e faça login.
2. Vá em **`/configuracoes`** (aba **Conexões**) e abra a seção **MCP (Consulta externa)**.
3. Gere um novo **Bearer token** (formato `mutano_v1...`) e copie o valor completo.
   - Guarde esse token apenas no app **Atalhos** do iPhone; nunca compartilhe ou grave em arquivos públicos.
4. Você pode instalar o atalho pronto diretamente pelo link oficial [https://www.icloud.com/shortcuts/de5242516fbc4511b8c360c9aecd9472](https://www.icloud.com/shortcuts/de5242516fbc4511b8c360c9aecd9472) ou pelo botão **Adicionar Atalho no iPhone** no card **Apple Pay (Atalho do iPhone)** em `/configuracoes?secao=conexoes` (também configurável via `NEXT_PUBLIC_APPLE_SHORTCUT_URL`).

---

## 2. Criar a Automação no app Atalhos do iPhone

1. Abra o app **Atalhos (Shortcuts)** no iPhone e toque na aba **Automação** (embaixo).
2. Toque em **+** (Nova Automação) e selecione **Transação** (Carteira / Apple Pay).
3. Em **Cartões**:
   - Marque **um ou vários cartões de crédito** cadastrados no sistema (ex.: Itaú Black, Nubank, C6).
   - **Deixe cartões de Vale-Alimentação (Alelo, Sodexo, Ticket, etc.) desmarcados.**
   - Dica para vários cartões do mesmo banco: inclua os **últimos 4 dígitos** no nome da conta no Mutano Contas (ex.: `Itaú Black 1234`) ou envie `last4` / `cardLast4` no JSON para vinculação exata.
4. Selecione **Executar Imediatamente** (para não pedir confirmação na tela a cada compra) e desative *Notificar ao Executar*, se preferir.
5. Toque em **Seguinte** e escolha **Nova Automação em Branco**.

---

## 3. Configurar a ação "Obter conteúdo de URL"

1. Na automação, adicione a ação **Obter conteúdo de URL** (*Get Contents of URL*).
2. Configure os campos exatamente assim:
   - **URL:** `https://mutanocontas.vercel.app/api/external/ingest`
   - **Método:** `POST`
3. Em **Cabeçalhos** (*Headers*), adicione:
   - `Authorization`: `Bearer <TOKEN>` (substituindo `<TOKEN>` pelo token copiado no passo 1)
   - `Content-Type`: `application/json`
4. Em **Corpo da Solicitação** (*Request Body*), escolha **JSON** e adicione os campos usando as variáveis da entrada da automação **Transação**:
   - `amount` (Texto ou Número): variável **Valor** da Transação
   - `merchant` (Texto): variável **Comerciante** (*Merchant*) da Transação
   - `cardName` (Texto): variável **Cartão ou Passe** (escolha exatamente **Cartão ou Passe** e **não** **Nome**, pois no iOS a variável **Nome** envia o nome da loja/transação em vez do cartão; ou texto fixo, ex.: `"Itaú Black 1234"`)
   - `last4` ou `cardLast4` (Texto, opcional, 4 dígitos): últimos 4 dígitos do cartão, quando disponíveis separadamente

> Dica: opcionalmente você também pode enviar `date` no formato `YYYY-MM-DD`. Se não enviar, o sistema usa a data de hoje no fuso `America/Sao_Paulo`.

---

## 4. Como funciona a vinculação multicartão, proteção e conciliação anti-duplicidade

- **Vinculação automática multicartão (`matchedBy` no retorno de sucesso):**
  1. `accountId`: vínculo direto pelo ID da conta quando informado.
  2. `last4`: extração dos 4 dígitos de `last4` / `cardLast4` / `cardName` e comparação com os 4 dígitos no nome da conta (priorizando `CREDIT_CARD`).
  3. `exact`: correspondência exata normalizada pelo nome da conta ou instituição/banco.
  4. `tokens`: pontuação pela quantidade de palavras/tokens completos casados (`>= 3` caracteres ou siglas conhecidas como `c6`, `xp`, `bb`) no nome/instituição + bônus para `CREDIT_CARD` (evitando que substrings curtas casem por engano com cartões como *"Alelo"* ou *"Sodexo"*). Na passada de `CREDIT_CARD`, também expande aliases exclusivos de cartões co-branded/linhas de emissores (ex.: `Latam`, `Azul`, `Credicard`, `Magalu`, `Passaí`, `Itaucard`, `Uniclass`, `Personnalité` → Itaú; `Ultravioleta` → Nubank; `Ourocard` → BB; `Carbon` → C6; `Ultrablue` → BTG; `Bradescard`, `Aeternum` → Bradesco).
  5. `single_card`: quando o usuário possui exatamente 1 cartão de crédito ativo e nenhum identificador é enviado, **ou** quando o `cardName` enviado é um rótulo genérico de bandeira (`Visa`, `Mastercard`, `Elo`, `Amex` / `American Express`, `Hipercard`, `Diners` acompanhado apenas de modificadores genéricos como `Gold`, `Black`, `Platinum`, `Infinite`, `Cartão`) sem outra marca/banco, sem `last4` informado, sem conflito com a bandeira do cartão cadastrado e sem repetir `merchant`.
- **Cartões não cadastrados, empates e respostas ignoradas (`ignored: true`):**
  - `unmatched_card`: `cardName` / `accountName` / `last4` não corresponde a nenhuma conta ativa.
  - `account_not_found`: `accountId` informado não existe ou não pertence ao usuário autenticado.
  - `ambiguous_card`: houve empate no maior score entre contas candidatas (ex.: dois cartões do mesmo banco sem `last4` ou token diferenciador) ou nenhum identificador foi enviado havendo 0 ou mais de 1 cartão de crédito cadastrado.
- **Idempotência contra reenvios:** se o iPhone enviar a mesma compra duas vezes (por exemplo, oscilação de rede), o mesmo `externalId` (`ingest:...`) impede a criação de uma segunda linha. Se o reenvio ocorrer tardiamente após o Pluggy já ter sincronizado ou conciliado a compra, o endpoint também detecta o lançamento `origin = "PLUGGY"` equivalente (mesmo tipo, valor em centavos, janela de **±3 dias** e descrição compatível) e retorna `{ ok: true, ignored: false, duplicate: true, transactionId }` sem duplicar.
- **Conciliação automática com o Pluggy:** quando o Open Finance (Pluggy) sincronizar a compra dias depois (janela de **±3 dias**, mesmo tipo e valor em centavos, e descrição compatível ou único pendente no valor), o sistema **atualiza o lançamento `ingest:...` existente** com `externalId`, `origin` (`"PLUGGY"`), `externalStatus`, `invoiceRef` e parcelas (`installmentNumber` e `installmentTotal`), **preservando a categoria já definida** (preenchendo apenas se ainda não houver categoria), em vez de criar uma transação duplicada.
