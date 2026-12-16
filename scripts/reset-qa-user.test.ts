import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  QA_USER_EMAIL,
  USER_OWNED_TABLES,
  assertSafeQaResetTarget,
  resetQaUser,
} from "./reset-qa-user.mjs";

const LOCAL_DB_URL = "postgresql://postgres:postgres@localhost:5432/financeiro";
const REMOTE_DB_URL = "postgresql://user:pass@ep-cool-host.us-east-2.aws.neon.tech/neondb";

describe("assertSafeQaResetTarget", () => {
  it("recusa e-mail real ou diferente do usuário QA", () => {
    expect(() =>
      assertSafeQaResetTarget("joaocxs10@gmail.com", LOCAL_DB_URL, ["--confirm"]),
    ).toThrow(/qa-teste@financeiro\.local/i);

    expect(() =>
      assertSafeQaResetTarget("", LOCAL_DB_URL, ["--confirm"]),
    ).toThrow(/qa-teste@financeiro\.local/i);
  });

  it("recusa execução sem --confirm", () => {
    expect(() =>
      assertSafeQaResetTarget(QA_USER_EMAIL, LOCAL_DB_URL, []),
    ).toThrow(/--confirm/);
  });

  it("recusa banco remoto sem --force-remote", () => {
    expect(() =>
      assertSafeQaResetTarget(QA_USER_EMAIL, REMOTE_DB_URL, ["--confirm"]),
    ).toThrow(/--force-remote/);
  });

  it("aceita banco local com --confirm", () => {
    expect(() =>
      assertSafeQaResetTarget(QA_USER_EMAIL, LOCAL_DB_URL, ["--confirm"]),
    ).not.toThrow();

    expect(() =>
      assertSafeQaResetTarget(
        "  QA-TESTE@financeiro.local ",
        "postgresql://postgres:postgres@127.0.0.1:5432/financeiro",
        ["--confirm"],
      ),
    ).not.toThrow();

    expect(() =>
      assertSafeQaResetTarget(
        QA_USER_EMAIL,
        "postgresql://postgres:postgres@financeiro-db:5432/financeiro",
        ["--confirm"],
      ),
    ).not.toThrow();
  });

  it("aceita banco remoto com --confirm --force-remote", () => {
    expect(() =>
      assertSafeQaResetTarget(QA_USER_EMAIL, REMOTE_DB_URL, [
        "--confirm",
        "--force-remote",
      ]),
    ).not.toThrow();
  });
});

describe("guarda de schema (USER_OWNED_TABLES)", () => {
  it("contém 100% das tabelas de src/db/schema.ts que referenciam users.id", () => {
    const schemaPath = path.resolve(process.cwd(), "src/db/schema.ts");
    const schemaSource = fs.readFileSync(schemaPath, "utf8");

    const tableDeclRegex = /export const \w+\s*=\s*pgTable\(\s*"([a-z_]+)"/g;
    const matches = [...schemaSource.matchAll(tableDeclRegex)];

    const schemaUserOwnedTables = [];
    for (let i = 0; i < matches.length; i++) {
      const tableName = matches[i][1];
      const startIndex = matches[i].index ?? 0;
      const endIndex = i + 1 < matches.length ? (matches[i + 1].index ?? schemaSource.length) : schemaSource.length;
      const tableBlock = schemaSource.slice(startIndex, endIndex);

      if (/\.references\(\s*\(\)\s*=>\s*users\.id\b/.test(tableBlock)) {
        schemaUserOwnedTables.push(tableName);
      }
    }

    expect(schemaUserOwnedTables.length).toBe(28);
    expect(new Set(USER_OWNED_TABLES).size).toBe(USER_OWNED_TABLES.length);

    const missingTables = schemaUserOwnedTables.filter(
      (tableName) => !USER_OWNED_TABLES.includes(tableName),
    );
    expect(missingTables).toEqual([]);
  });
});

describe("resetQaUser", () => {
  function createMockSql({
    user = { id: "qa_user_123", email: QA_USER_EMAIL },
    chatIds = ["chat_1", "chat_2"],
  }: {
    user?: { id: string; email: string } | null;
    chatIds?: string[];
  } = {}) {
    const queries: Array<{ sql: string; values: unknown[] }> = [];

    const tx = (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sqlText = strings.reduce((acc, part, idx) => {
        const val = idx < values.length ? values[idx] : undefined;
        const rendered =
          val && typeof val === "object" && "__identifier" in val
            ? `"${String((val as { __identifier: string }).__identifier)}"`
            : idx < values.length
              ? `$${idx + 1}`
              : "";
        return acc + part + rendered;
      }, "");

      const normalized = sqlText.replace(/\s+/g, " ").trim();
      queries.push({ sql: normalized, values });

      if (normalized.startsWith("SELECT id, email FROM users")) {
        return Promise.resolve(user ? [user] : []);
      }
      if (normalized.startsWith("SELECT chat_id FROM telegram_links")) {
        return Promise.resolve(chatIds.map((chat_id) => ({ chat_id })));
      }
      if (normalized.startsWith("DELETE FROM telegram_chat_state")) {
        return Promise.resolve({ count: chatIds.length });
      }
      if (normalized.startsWith("DELETE FROM rate_limits")) {
        return Promise.resolve({ count: 2 });
      }
      if (normalized.startsWith("DELETE FROM ")) {
        return Promise.resolve({ count: 1 });
      }
      if (normalized.startsWith("UPDATE users SET")) {
        return Promise.resolve({ count: 1 });
      }
      return Promise.resolve({ count: 0 });
    };

    const txProxy = new Proxy(tx, {
      apply(target, _thisArg, argArray: unknown[]) {
        const first = argArray[0];
        if (Array.isArray(first) && "raw" in first) {
          return target(first as TemplateStringsArray, ...argArray.slice(1));
        }
        return { __identifier: String(first) };
      },
    });

    const sql = {
      begin: vi.fn(async (callback) => callback(txProxy)),
      queries,
    };

    return sql;
  }

  it("não abre transação se as travas de segurança falharem", async () => {
    const sql = createMockSql();

    await expect(
      resetQaUser(sql, {
        email: "outro@financeiro.local",
        databaseUrl: LOCAL_DB_URL,
        argv: ["--confirm"],
      }),
    ).rejects.toThrow();

    expect(sql.begin).not.toHaveBeenCalled();
  });

  it("lança erro se o usuário QA não existir", async () => {
    const sql = createMockSql({ user: null });

    await expect(
      resetQaUser(sql, {
        email: QA_USER_EMAIL,
        databaseUrl: LOCAL_DB_URL,
        argv: ["--confirm"],
      }),
    ).rejects.toThrow(/não encontrado/i);
  });

  it("limpa todas as tabelas, telegram_chat_state, rate_limits e faz UPDATE (sem DELETE) em users", async () => {
    const sql = createMockSql({
      user: { id: "qa_user_123", email: QA_USER_EMAIL },
      chatIds: ["chat_100"],
    });

    const result = await resetQaUser(sql, {
      email: QA_USER_EMAIL,
      databaseUrl: LOCAL_DB_URL,
      argv: ["--confirm"],
    });

    expect(sql.begin).toHaveBeenCalledTimes(1);
    expect(result.email).toBe(QA_USER_EMAIL);
    expect(result.userId).toBe("qa_user_123");
    expect(result.chatStatesDeleted).toBe(1);
    expect(result.rateLimitsDeleted).toBe(2);
    expect(Object.keys(result.tableDeletions)).toEqual([...USER_OWNED_TABLES]);

    const deleteQueries = sql.queries
      .filter((q) => q.sql.startsWith("DELETE FROM "))
      .map((q) => q.sql);

    expect(deleteQueries.some((q) => /^DELETE FROM "?users"?\b/i.test(q))).toBe(false);
    expect(deleteQueries.some((q) => q.includes("DELETE FROM telegram_chat_state"))).toBe(true);
    expect(deleteQueries.some((q) => q.includes("DELETE FROM rate_limits"))).toBe(true);

    for (const tableName of USER_OWNED_TABLES) {
      expect(
        deleteQueries.some((q) => q.includes(`DELETE FROM "${tableName}" WHERE user_id =`)),
      ).toBe(true);
    }

    const rateLimitQuery = sql.queries.find((q) =>
      q.sql.startsWith("DELETE FROM rate_limits"),
    );
    expect(rateLimitQuery?.values[0]).toEqual([
      `login:${QA_USER_EMAIL}`,
      `register:${QA_USER_EMAIL}`,
    ]);

    const updateUserQuery = sql.queries.find((q) =>
      q.sql.startsWith("UPDATE users SET"),
    );
    expect(updateUserQuery).toBeDefined();
    expect(updateUserQuery?.sql).toContain("usage_profile = 'hibrido'");
    expect(updateUserQuery?.sql).toContain("monthly_income_cents = 0");
    expect(updateUserQuery?.sql).toContain("emergency_months = 6");
    expect(updateUserQuery?.sql).toContain("savings_target_pct = 20");
    expect(updateUserQuery?.sql).toContain("onboarded_at = NULL");
    expect(updateUserQuery?.sql).toContain("external_token_version = external_token_version + 1");
    expect(updateUserQuery?.sql).toContain("last_login_at = NULL");
    expect(updateUserQuery?.sql).toContain("updated_at = NOW()");
    expect(updateUserQuery?.values).toEqual(["qa_user_123", QA_USER_EMAIL]);
  });
});
