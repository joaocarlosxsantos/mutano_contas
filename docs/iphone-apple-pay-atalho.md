# Ingestão automática do Apple Pay (iPhone Atalhos)

Este guia mostra como enviar automaticamente suas compras do **Apple Pay** no iPhone para o Financeiro, sem duplicar lançamentos quando o **Pluggy (Open Finance)** sincronizar depois.

---

## 1. Gerar o Bearer token no site

1. Acesse o sistema em [https://mutanocontas.vercel.app](https://mutanocontas.vercel.app) e faça login.
2. Vá em **`/configuracoes`** e abra a seção **MCP (Consulta externa)**.
3. Gere um novo **Bearer token** (formato `mutano_v1...`) e copie o valor completo.
   - Guarde esse token apenas no app **Atalhos** do iPhone; nunca compartilhe ou grave em arquivos públicos.

---

## 2. Criar a Automação no app Atalhos do iPhone

1. Abra o app **Atalhos (Shortcuts)** no iPhone e toque na aba **Automação** (embaixo).
2. Toque em **+** (Nova Automação) e selecione **Transação** (Carteira / Apple Pay).
3. Em **Cartões**:
   - Marque **somente o cartão do Itaú** (ou os cartões cadastrados no sistema).
   - **Deixe cartões de Vale-Alimentação (Alelo, Sodexo, Ticket, etc.) desmarcados.**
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
4. Em **Corpo da Solicitação** (*Request Body*), escolha **JSON** e adicione os 3 campos usando as variáveis da entrada da automação **Transação**:
   - `amount` (Texto ou Número): variável **Valor** da Transação
   - `merchant` (Texto): variável **Comerciante** (*Merchant*) da Transação
   - `cardName` (Texto): variável **Cartão ou Passe** (ou texto fixo `"Itaú"`)

> Dica: opcionalmente você também pode enviar `date` no formato `YYYY-MM-DD`. Se não enviar, o sistema usa a data de hoje no fuso `America/Sao_Paulo`.

---

## 4. Como funciona a proteção e a conciliação anti-duplicidade

- **Cartões não cadastrados são ignorados:** se por acaso um cartão como *"Vale Alimentação"*, *"Alelo"* ou *"Sodexo"* disparar o atalho, o endpoint compara `cardName` com suas contas ativas no sistema e responde `{ ok: true, ignored: true, reason: "unmatched_card" }` **sem gravar nada**.
- **Idempotência contra reenvios:** se o iPhone enviar a mesma compra duas vezes (por exemplo, oscilação de rede), o mesmo `externalId` (`ingest:...`) impede a criação de uma segunda linha.
- **Conciliação automática com o Pluggy:** quando o Open Finance (Pluggy) sincronizar a compra dias depois (janela de **±3 dias**, mesmo tipo e valor em centavos, e descrição compatível ou único pendente no valor), o sistema **atualiza o lançamento `ingest:...` existente** com os dados oficiais do Pluggy (preservando sua categoria já definida) em vez de criar uma transação duplicada.
