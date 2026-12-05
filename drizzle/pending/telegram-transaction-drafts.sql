-- PROPOSTA DA ETAPA 4. NAO APLICADA, NAO PUBLICADA.
-- Nao integra o journal do Drizzle: aguardar autorizacao do dono antes de
-- incorporar ao schema ativo e gerar uma migration numerada.
--
-- Motivo: manter uma confirmacao consumida mesmo depois de Desfazer/excluir
-- o lancamento. O watermark de update_id nao impede um novo toque no botao
-- antigo com outro update_id. Memoria local nao persiste entre instancias.
--
-- Contrato da futura implementacao (ainda nao ativada):
-- * parser local estrito, sem IA obrigatoria; todo valor em centavos;
-- * vinculo atual do chat/dono revalidado em cada confirmacao/Desfazer;
-- * conta/categoria do dono e perfil manual/hibrido revalidados ao confirmar;
-- * nenhuma gravacao financeira antes da confirmacao explicita;
-- * SELECT FOR UPDATE no rascunho; confirmacao + lancamento na mesma transacao;
-- * fingerprint estavel no lancamento: telegram:<draft_id>;
-- * confirmacao repetida retorna o recibo; UNDONE nunca volta para PENDING;
-- * Desfazer so remove o lancamento criado pelo bot e ainda inalterado,
--   comparando dono, fingerprint e hash do conteudo confirmado;
-- * nenhum callback pode reativar um recibo expirado, cancelado ou desfeito;
-- * botoes com identificador opaco + assinatura, abaixo dos 64 bytes;
-- * sem dados brutos de webhook, tokens ou segredos nesta tabela.

CREATE TABLE "telegram_transaction_drafts" (
  "id" varchar(32) PRIMARY KEY NOT NULL,
  "user_id" varchar(32) NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "chat_id" text NOT NULL,
  "link_created_at" timestamp with time zone NOT NULL,
  "source_update_id" integer NOT NULL,
  -- Pode ficar nula enquanto o dono escolhe entre suas contas manuais.
  "account_id" varchar(32) REFERENCES "accounts"("id") ON DELETE SET NULL,
  "category_id" varchar(32) REFERENCES "categories"("id") ON DELETE SET NULL,
  "description" varchar(255) NOT NULL,
  "amount_cents" integer NOT NULL,
  "transaction_date" date NOT NULL,
  "kind" "category_kind" DEFAULT 'EXPENSE' NOT NULL,
  "nature" "expense_nature" DEFAULT 'VARIABLE' NOT NULL,
  "status" text DEFAULT 'PENDING' NOT NULL,
  -- Recibo intencionalmente SEM FK para transactions: deve sobreviver a
  -- Desfazer e a exclusoes pelo app, impedindo recriacao pelo botao antigo.
  "transaction_id" varchar(32),
  "confirmed_payload_hash" varchar(64),
  "expires_at" timestamp with time zone DEFAULT (now() + interval '10 minutes') NOT NULL,
  "confirmed_at" timestamp with time zone,
  "undo_until" timestamp with time zone,
  "undone_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "telegram_drafts_source_key"
    UNIQUE ("user_id", "chat_id", "link_created_at", "source_update_id"),
  CONSTRAINT "telegram_drafts_amount_chk"
    CHECK ("amount_cents" BETWEEN 1 AND 2000000000),
  CONSTRAINT "telegram_drafts_description_chk"
    CHECK (char_length(btrim("description")) BETWEEN 2 AND 255
      AND "description" !~ '[[:cntrl:]]'),
  CONSTRAINT "telegram_drafts_chat_chk"
    CHECK ("chat_id" ~ '^[1-9][0-9]{0,15}$'),
  CONSTRAINT "telegram_drafts_update_chk"
    CHECK ("source_update_id" BETWEEN 0 AND 2147483647),
  CONSTRAINT "telegram_drafts_expiry_chk"
    CHECK ("expires_at" > "created_at"),
  CONSTRAINT "telegram_drafts_hash_chk"
    CHECK ("confirmed_payload_hash" IS NULL OR "confirmed_payload_hash" ~ '^[a-f0-9]{64}$'),
  CONSTRAINT "telegram_drafts_state_chk" CHECK (
    ("status" IN ('PENDING', 'CANCELLED', 'EXPIRED')
      AND "transaction_id" IS NULL AND "confirmed_payload_hash" IS NULL
      AND "confirmed_at" IS NULL AND "undo_until" IS NULL AND "undone_at" IS NULL)
    OR
    ("status" = 'CONFIRMED'
      AND "transaction_id" IS NOT NULL AND "confirmed_payload_hash" IS NOT NULL
      AND "confirmed_at" IS NOT NULL AND "undo_until" IS NOT NULL AND "undo_until" > "confirmed_at"
      AND "undone_at" IS NULL)
    OR
    ("status" = 'UNDONE'
      AND "transaction_id" IS NOT NULL AND "confirmed_payload_hash" IS NOT NULL
      AND "confirmed_at" IS NOT NULL AND "undo_until" IS NOT NULL AND "undo_until" > "confirmed_at"
      AND "undone_at" IS NOT NULL AND "undone_at" >= "confirmed_at")
  )
);

CREATE INDEX "telegram_drafts_owner_status_expiry_idx"
  ON "telegram_transaction_drafts" ("user_id", "status", "expires_at");

CREATE UNIQUE INDEX "telegram_drafts_transaction_key"
  ON "telegram_transaction_drafts" ("user_id", "transaction_id")
  WHERE "transaction_id" IS NOT NULL;

-- A futura limpeza deve respeitar expires_at/undo_until e a validade dos
-- callbacks. Nunca excluir um recibo consumido enquanto ele puder autorizar
-- uma acao. Ao excluir o usuario, o ON DELETE CASCADE remove seus recibos.
