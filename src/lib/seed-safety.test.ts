import { describe, expect, it } from "vitest";
import { assertSafeSeedDatabaseUrl } from "../../scripts/seed.mjs";

describe("assertSafeSeedDatabaseUrl", () => {
  it("allows local database hosts without --force-remote", () => {
    expect(() =>
      assertSafeSeedDatabaseUrl("postgres://user:secret@localhost:5432/financeiro"),
    ).not.toThrow();
    expect(() =>
      assertSafeSeedDatabaseUrl("postgres://user:secret@127.0.0.1:5432/financeiro"),
    ).not.toThrow();
    expect(() =>
      assertSafeSeedDatabaseUrl("postgres://user:secret@financeiro-db:5432/financeiro"),
    ).not.toThrow();
  });

  it("refuses remote database hosts without leaking URL or credentials", () => {
    const remoteUrl = "postgres://admin:supersecretpass@ep-cool-host.neon.tech/neondb?sslmode=require";
    let message = "";
    try {
      assertSafeSeedDatabaseUrl(remoteUrl);
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain("--force-remote");
    expect(message).not.toContain("admin");
    expect(message).not.toContain("supersecretpass");
    expect(message).not.toContain("ep-cool-host.neon.tech");
    expect(message).not.toContain("neondb");
  });

  it("allows remote database hosts when --force-remote is provided", () => {
    const remoteUrl = "postgres://admin:supersecretpass@ep-cool-host.neon.tech/neondb?sslmode=require";
    expect(() => assertSafeSeedDatabaseUrl(remoteUrl, ["--force-remote"])).not.toThrow();
  });

  it("refuses missing or malformed DATABASE_URL without leaking input", () => {
    expect(() => assertSafeSeedDatabaseUrl(undefined)).toThrow("DATABASE_URL");
    let invalidMessage = "";
    try {
      assertSafeSeedDatabaseUrl("not-a-url-secret-token");
    } catch (error) {
      invalidMessage = error instanceof Error ? error.message : String(error);
    }
    expect(invalidMessage).toContain("DATABASE_URL");
    expect(invalidMessage).not.toContain("secret-token");
  });
});
