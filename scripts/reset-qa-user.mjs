/**
 * Reseta os dados do usuário QA (qa-teste@financeiro.local) preservando a conta.
 *
 *   npm run qa:reset -- --confirm
 *   npm run qa:reset -- --confirm --force-remote
 */
import postgres from "postgres";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const QA_USER_EMAIL = "qa-teste@financeiro.local";

const LOCAL_DB_HOSTS = new Set(["localhost", "127.0.0.1", "financeiro-db"]);

const TABLE_NAME_PATTERN = /^[a-z_]+$/;

/**
 * Todas as 29 tabelas de src/db/schema.ts que referenciam users.id,
 * listadas em ordem segura de deleção (filhas antes de pais).
 * @type {readonly string[]}
 */
export const USER_OWNED_TABLES = Object.freeze([
  "external_ingest_events",
  "transactions",
  "transaction_splits",
  "telegram_transaction_drafts",
  "telegram_deliveries",
  "telegram_preferences",
  "telegram_links",
  "telegram_link_codes",
  "open_finance_deleted",
  "open_finance_invoices",
  "open_finance_connections",
  "open_finance_credentials",
  "user_ai_credentials",
  "goal_recurring_rules",
  "goals",
  "debts",
  "recurring_rules",
  "budgets",
  "import_batches",
  "bills",
  "bill_rules",
  "bill_groupings",
  "shared_groups",
  "category_rules",
  "categories",
  "accounts",
  "push_subscriptions",
  "in_app_notifications",
  "user_notification_preferences",
]);

const USER_OWNED_TABLE_SET = new Set(USER_OWNED_TABLES);

/**
 * Valida que o reset só pode atingir o usuário QA, com confirmação explícita
 * e proteção contra execução acidental em banco remoto.
 * @param {string} email
 * @param {string | undefined} databaseUrl
 * @param {string[]} [argv]
 */
export function assertSafeQaResetTarget(email, databaseUrl, argv = []) {
  if (typeof email !== "string" || email.trim().toLowerCase() !== QA_USER_EMAIL) {
    throw new Error(
      `Recusado: apenas o usuário QA (${QA_USER_EMAIL}) pode ser resetado.`,
    );
  }

  if (!Array.isArray(argv) || !argv.includes("--confirm")) {
    throw new Error(
      "Recusado: confirmação obrigatória ausente. Passe --confirm para executar o reset do usuário QA.",
    );
  }

  if (!databaseUrl) {
    throw new Error(
      "DIRECT_URL ou DATABASE_URL não definida. Crie o .env a partir do .env.example.",
    );
  }

  let hostname;
  try {
    hostname = new URL(databaseUrl).hostname.toLowerCase();
  } catch {
    throw new Error("Recusado: URL do banco inválida.");
  }

  if (!LOCAL_DB_HOSTS.has(hostname) && !argv.includes("--force-remote")) {
    throw new Error(
      "Recusado: o banco não aponta para um host local (localhost, 127.0.0.1 ou financeiro-db). Use --force-remote para confirmar execução remota.",
    );
  }
}

/**
 * Executa o reset transacional dos dados do usuário QA sem remover o registro em users.
 * @param {any} sql
 * @param {{ email?: string, databaseUrl?: string, argv?: string[] }} [options]
 */
export async function resetQaUser(
  sql,
  {
    email = QA_USER_EMAIL,
    databaseUrl = process.env.DIRECT_URL || process.env.DATABASE_URL,
    argv = [],
  } = {},
) {
  assertSafeQaResetTarget(email, databaseUrl, argv);

  return sql.begin(async (tx) => {
    const usersFound = await tx`
      SELECT id, email
      FROM users
      WHERE email = ${QA_USER_EMAIL}
      LIMIT 1
    `;

    const user = usersFound[0];
    if (!user) {
      throw new Error(`Usuário QA (${QA_USER_EMAIL}) não encontrado no banco.`);
    }

    const telegramLinks = await tx`
      SELECT chat_id
      FROM telegram_links
      WHERE user_id = ${user.id}
    `;

    const chatIds = telegramLinks
      .map((row) => row.chat_id)
      .filter((chatId) => typeof chatId === "string" && chatId.length > 0);

    let chatStatesDeleted = 0;
    if (chatIds.length > 0) {
      const chatStateResult = await tx`
        DELETE FROM telegram_chat_state
        WHERE chat_id = ANY(${chatIds})
      `;
      chatStatesDeleted = chatStateResult?.count ?? 0;
    }

    const tableDeletions = {};
    for (const tableName of USER_OWNED_TABLES) {
      if (!USER_OWNED_TABLE_SET.has(tableName) || !TABLE_NAME_PATTERN.test(tableName)) {
        throw new Error(`Tabela não permitida na whitelist: ${tableName}`);
      }
      const deleteResult = await tx`
        DELETE FROM ${tx(tableName)}
        WHERE user_id = ${user.id}
      `;
      tableDeletions[tableName] = deleteResult?.count ?? 0;
    }

    const rateLimitKeys = [`login:${QA_USER_EMAIL}`, `register:${QA_USER_EMAIL}`];
    const rateLimitsResult = await tx`
      DELETE FROM rate_limits
      WHERE key = ANY(${rateLimitKeys})
    `;
    const rateLimitsDeleted = rateLimitsResult?.count ?? 0;

    await tx`
      UPDATE users
      SET
        usage_profile = 'hibrido',
        monthly_income_cents = 0,
        emergency_months = 6,
        savings_target_pct = 20,
        onboarded_at = NULL,
        external_token_version = external_token_version + 1,
        last_login_at = NULL,
        updated_at = NOW()
      WHERE id = ${user.id} AND email = ${QA_USER_EMAIL}
    `;

    return {
      email: QA_USER_EMAIL,
      userId: user.id,
      tableDeletions,
      rateLimitsDeleted,
      chatStatesDeleted,
    };
  });
}

/**
 * @param {string | undefined} [databaseUrl]
 * @param {string[]} [argv]
 */
export async function runQaReset(
  databaseUrl = process.env.DIRECT_URL || process.env.DATABASE_URL,
  argv = process.argv.slice(2),
) {
  assertSafeQaResetTarget(QA_USER_EMAIL, databaseUrl, argv);
  const sql = postgres(databaseUrl, { max: 1 });
  try {
    const summary = await resetQaUser(sql, {
      email: QA_USER_EMAIL,
      databaseUrl,
      argv,
    });
    console.log(JSON.stringify(summary, null, 2));
    return summary;
  } finally {
    await sql.end();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runQaReset().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
