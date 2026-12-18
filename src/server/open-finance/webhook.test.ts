import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ sync: vi.fn(), findConnection: vi.fn(), markError: vi.fn().mockResolvedValue(undefined), dispatch: vi.fn(), owner: vi.fn().mockResolvedValue([]), select: vi.fn(), where: vi.fn(), decrypt: vi.fn(), update: vi.fn(), repair: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/db", () => ({ db: { select: (...args: unknown[]) => {
  mocks.select(...args);
  const query = { limit: mocks.owner, orderBy: () => query };
  return { from: () => ({ where: (predicate: unknown) => { mocks.where(predicate); return query; }, limit: mocks.owner, orderBy: () => query }) };
}, update: (...args: unknown[]) => { mocks.update(...args); return { set: (values: unknown) => ({ where: (predicate: unknown) => mocks.repair(values, predicate) }) }; } } }));
vi.mock("./crypto", () => ({ decryptSecret: mocks.decrypt, secretFingerprint: (value: string) => `hash:${value}` }));
vi.mock("./sync", () => ({ syncOpenFinanceForUser: mocks.sync }));
vi.mock("@/server/notifications/dispatcher", () => ({ notificationDispatcher: { dispatch: mocks.dispatch } }));

import { handlePluggyWebhook, pickOpenFinanceConnection } from "./webhook";

const secret = "pluggy-secret";
const scheduled: Array<() => Promise<void>> = [];
const deps = { findConnection: mocks.findConnection, markConnectionError: mocks.markError, schedule: (task: () => Promise<void>) => { scheduled.push(task); } };
const request = (body: unknown, headers: Record<string, string> = { "x-webhook-secret": secret }) =>
  new Request("https://app.test/api/open-finance/webhook", { method: "POST", headers, body: JSON.stringify(body) });
const updated = (eventId: string, itemId = "item-1", clientUserId = "owner-1") => ({
  event: "item/updated", eventId, itemId, clientUserId, clientId: "client-app", triggeredBy: "SYNC",
});

afterEach(() => { vi.clearAllMocks(); scheduled.length = 0; });

describe("webhook Pluggy item/updated", () => {
  it("sem segredo configurado responde 503", async () => {
    const response = await handlePluggyWebhook(request(updated("e-503")), undefined, deps);
    expect(response.status).toBe(503);
    expect(mocks.findConnection).not.toHaveBeenCalled();
  });

  it("rejeita segredo errado/ausente sem consultar a conexão", async () => {
    expect((await handlePluggyWebhook(request(updated("e-401"), { "x-webhook-secret": "wrong" }), secret, deps)).status).toBe(401);
    expect((await handlePluggyWebhook(request(updated("e-401b"), {}), secret, deps)).status).toBe(401);
    expect(mocks.findConnection).not.toHaveBeenCalled();
  });

  it("autentica, localiza a conexão e agenda o sync depois do ACK", async () => {
    mocks.findConnection.mockResolvedValue({ id: "conn-1", userId: "owner-1" });
    mocks.sync.mockResolvedValue({ ok: true, status: "UPDATED", imported: 3, accounts: [{ inserted: 3 }] });
    mocks.dispatch.mockResolvedValue({});
    const response = await handlePluggyWebhook(request(updated("e-202", "private-item", "owner-1")), secret, deps);
    expect(response.status).toBe(202);
    expect(mocks.findConnection).toHaveBeenCalledWith("private-item", "owner-1");
    expect(mocks.sync).not.toHaveBeenCalled();
    expect(scheduled).toHaveLength(1);
    await scheduled[0]!();
    expect(mocks.sync).toHaveBeenCalledWith("owner-1", "conn-1", "webhook");
    expect(mocks.dispatch).toHaveBeenCalledWith(expect.objectContaining({ userId: "owner-1", category: "syncAlerts", type: "pluggy_sync_updated" }));
  });

  it("trata item/error atualizando status/lastErrorCode e ignora eventos desconhecidos", async () => {
    mocks.findConnection.mockResolvedValueOnce({ id: "conn-err", userId: "owner-1" });
    const errRes = await handlePluggyWebhook(request({ event: "item/error", eventId: "e-error", itemId: "item-1", error: { code: "USER_AUTHORIZATION_EXPIRED" } }), secret, deps);
    expect(errRes.status).toBe(200);
    expect(mocks.markError).toHaveBeenCalledWith("conn-err", "owner-1", "LOGIN_ERROR", "webhook:PLUGGY_ITEM_LOGIN_ERROR_USER_AUTHORIZATION_EXPIRED");

    const ignored = await handlePluggyWebhook(request({ event: "item/waiting_user_input", eventId: "e-wait", itemId: "item-1" }), secret, deps);
    expect(ignored.status).toBe(200);
    expect(await ignored.json()).toMatchObject({ ignored: true });

    mocks.findConnection.mockResolvedValue(null);
    const unknown = await handlePluggyWebhook(request(updated("e-unknown", "outro-item")), secret, deps);
    expect(unknown.status).toBe(200);
    expect(await unknown.json()).toMatchObject({ ignored: true });
    expect(scheduled).toHaveLength(0);
  });

  it("payload inválido responde 400 e corpo grande responde 413", async () => {
    expect((await handlePluggyWebhook(request({ event: "item/updated" }), secret, deps)).status).toBe(400);
    expect((await handlePluggyWebhook(request({ event: "item/updated", itemId: "item-1", eventId: 1 }), secret, deps)).status).toBe(400);
    const huge = new Request("https://app.test/api/open-finance/webhook", {
      method: "POST", headers: { "x-webhook-secret": secret, "content-length": String(20_000) }, body: "{}",
    });
    expect((await handlePluggyWebhook(huge, secret, deps)).status).toBe(413);
  });

  it("deduplica eventId e devolve 500 se o lookup falhar", async () => {
    mocks.findConnection.mockResolvedValue({ id: "conn-1", userId: "owner-1" });
    expect((await handlePluggyWebhook(request(updated("e-dup")), secret, deps)).status).toBe(202);
    mocks.sync.mockResolvedValue({ ok: true, status: "UPDATED", imported: 0, accounts: [] });
    await scheduled[0]!();
    const duplicate = await handlePluggyWebhook(request(updated("e-dup")), secret, deps);
    expect(duplicate.status).toBe(200);
    expect(await duplicate.json()).toMatchObject({ duplicate: true });
    expect(scheduled).toHaveLength(1);

    mocks.findConnection.mockRejectedValue(new Error("db down"));
    const failure = await handlePluggyWebhook(request(updated("e-db")), secret, deps);
    expect(failure.status).toBe(500);
  });
});

describe("webhook Pluggy: segredo na URL, eventos e dedupe estável", () => {
  const urlRequest = (body: unknown, query: string) =>
    new Request(`https://app.test/api/open-finance/webhook${query}`, { method: "POST", headers: {}, body: JSON.stringify(body) });

  it("rejeita ?secret= na query string quando o header x-webhook-secret não está presente", async () => {
    mocks.findConnection.mockResolvedValue({ id: "conn-q", userId: "owner-1" });
    expect((await handlePluggyWebhook(urlRequest(updated("e-q1"), `?secret=${secret}`), secret, deps)).status).toBe(401);
    expect((await handlePluggyWebhook(urlRequest(updated("e-q2"), "?secret=nope"), secret, deps)).status).toBe(401);
    expect((await handlePluggyWebhook(urlRequest(updated("e-q3"), ""), secret, deps)).status).toBe(401);
    expect(mocks.findConnection).not.toHaveBeenCalled();
  });

  it("header com segredo errado não é salvo pelo ?secret= correto", async () => {
    const response = await handlePluggyWebhook(
      new Request(`https://app.test/api/open-finance/webhook?secret=${secret}`, { method: "POST", headers: { "x-webhook-secret": "wrong" }, body: JSON.stringify(updated("e-h")) }),
      secret,
      deps,
    );
    expect(response.status).toBe(401);
  });

  it("aceita transactions/created e ignora outros eventos", async () => {
    mocks.findConnection.mockResolvedValue({ id: "conn-t", userId: "owner-1" });
    const created = await handlePluggyWebhook(request({ event: "transactions/created", eventId: "e-tx", itemId: "item-1" }), secret, deps);
    expect(created.status).toBe(202);
    expect(scheduled).toHaveLength(1);
    mocks.sync.mockResolvedValue({ ok: true, status: "UPDATED", imported: 0 });
    await scheduled[0]!();
    expect(mocks.sync).toHaveBeenCalledWith("owner-1", "conn-t", "webhook");
    expect(mocks.dispatch).toHaveBeenCalledWith(expect.objectContaining({ body: expect.stringContaining("Sem transações novas") }));
    mocks.dispatch.mockClear();
    mocks.sync.mockResolvedValue({ ok: true, status: "UPDATED", imported: 0, error: "parcial" });
    await scheduled[0]!();
    expect(mocks.dispatch).not.toHaveBeenCalled();
    const other = await handlePluggyWebhook(request({ event: "item/login_succeeded", eventId: "e-ls", itemId: "item-1" }), secret, deps);
    expect(await other.json()).toMatchObject({ ignored: true });
  });

  it("chave de dedupe é estável: mesmo evento repetido não reagenda, e a notificação não usa Date.now", async () => {
    mocks.findConnection.mockResolvedValue({ id: "conn-s", userId: "owner-1" });
    mocks.sync.mockResolvedValue({ ok: true, status: "UPDATED", imported: 1, accounts: [{ inserted: 1 }] });
    mocks.dispatch.mockResolvedValue({});
    expect((await handlePluggyWebhook(request(updated("e-stable")), secret, deps)).status).toBe(202);
    await scheduled[0]!();
    expect((await handlePluggyWebhook(request(updated("e-stable")), secret, deps)).status).toBe(200);
    expect(scheduled).toHaveLength(1);
    const dedupeKey = mocks.dispatch.mock.calls[0]?.[0]?.dedupeKey as string;
    expect(dedupeKey).toMatch(/^pluggy_sync_[0-9a-f]{40}$/);
  });

  it("webhookEventKey: eventId diferente gera chave diferente; sem eventId usa hash do corpo", async () => {
    const { webhookEventKey } = await import("./webhook");
    expect(webhookEventKey("item/updated", "i", "a", "x")).not.toBe(webhookEventKey("item/updated", "i", "b", "x"));
    expect(webhookEventKey("item/updated", "i", undefined, "x")).toBe(webhookEventKey("item/updated", "i", undefined, "x"));
    expect(webhookEventKey("item/updated", "i", undefined, "x")).not.toBe(webhookEventKey("item/updated", "i", undefined, "y"));
  });
});

 describe("retentativas e contagem de insercoes", () => {
  it.each(["throw", "error", "skipped"])("preserva evento apos %s", async failure => {
    mocks.findConnection.mockResolvedValue({ id: "conn-retry", userId: "owner-1" });
    const wait = vi.fn().mockResolvedValue(undefined);
    if (failure === "throw") mocks.sync.mockRejectedValueOnce(new Error("offline"));
    else mocks.sync.mockResolvedValue(failure === "skipped" ? { skipped: true } : { error: "partial" });
    const body = updated(`retry-${failure}`);
    await handlePluggyWebhook(request(body), secret, { ...deps, wait });
    await scheduled[0]!();
    expect(mocks.dispatch).not.toHaveBeenCalled();
    if (failure === "skipped") { expect(wait).toHaveBeenCalledWith(5_000); expect(mocks.sync).toHaveBeenCalledTimes(2); }
    expect((await handlePluggyWebhook(request(body), secret, { ...deps, wait })).status).toBe(202);
  });
  it("retry curto conclui e conta apenas insercoes", async () => {
    mocks.findConnection.mockResolvedValue({ id: "conn-retry-ok", userId: "owner-1" });
    mocks.sync.mockResolvedValueOnce({ skipped: true }).mockResolvedValueOnce({ ok: true, status: "UPDATED", imported: 9, accounts: [{ inserted: 2, updated: 7 }] });
    const wait = vi.fn().mockResolvedValue(undefined);
    const body = updated("retry-ok");
    await handlePluggyWebhook(request(body), secret, { ...deps, wait });
    await scheduled[0]!();
    expect(mocks.dispatch).toHaveBeenCalledWith(expect.objectContaining({ body: expect.stringContaining("2 novas") }));
    expect((await handlePluggyWebhook(request(body), secret, deps)).status).toBe(200);
  });
  it("atualizacoes sem insercoes usam mensagem e dedupe diarios", async () => {
    mocks.findConnection.mockResolvedValue({ id: "conn-updates", userId: "owner-1" });
    mocks.sync.mockResolvedValue({ ok: true, status: "UPDATED", imported: 9, accounts: [{ inserted: 0, updated: 9 }] });
    await handlePluggyWebhook(request(updated("only-updates")), secret, deps);
    await scheduled[0]!();
    expect(mocks.dispatch).toHaveBeenCalledWith(expect.objectContaining({ body: "Dados atualizados pelo banco. Sem transacoes novas.".replace("transacoes", "transa\u00e7\u00f5es"), dedupeKey: expect.stringMatching(/^pluggy_sync_idle_conn-updates_/) }));
  });
});

 describe("falha isolada de notificacao", () => {
  it("loga notify_failed e deduplica evento sem repetir sync concluido", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      mocks.findConnection.mockResolvedValue({ id: "conn-notify-failure", userId: "owner-1" });
      mocks.sync.mockResolvedValue({ ok: true, status: "UPDATED", imported: 1, accounts: [{ inserted: 1 }] });
      mocks.dispatch.mockRejectedValueOnce(new Error("offline"));
      const body = updated("notify-failure-event");
      await handlePluggyWebhook(request(body), secret, deps);
      await expect(scheduled[0]!()).resolves.toBeUndefined();
      expect(log).toHaveBeenCalledWith("[pluggy-webhook]", expect.objectContaining({ status: "notify_failed" }));
      expect(log).not.toHaveBeenCalledWith("[pluggy-webhook]", expect.objectContaining({ status: "sync_failed" }));
      const retry = await handlePluggyWebhook(request(body), secret, deps);
      expect(await retry.json()).toMatchObject({ duplicate: true });
      expect(mocks.sync).toHaveBeenCalledTimes(1);
      expect(scheduled).toHaveLength(1);
    } finally { log.mockRestore(); }
  });
});

 describe("logs seguros dos desfechos", () => {
  it("registra rejeicoes, recebimento e eventos ignorados sem dados sensiveis", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const privateItem = "private-item-not-for-logs";
    const privateBody = "private-body-not-for-logs";
    const wrongSecret = "wrong-secret-not-for-logs";
    const makeRequest = (body: string, headers: Record<string, string>, query = "") => new Request(`https://app.test/api/open-finance/webhook${query}`, { method: "POST", headers, body });
    try {
      await handlePluggyWebhook(request(updated("log-unavailable")), undefined, deps);
      expect(warn).toHaveBeenCalledWith("[pluggy-webhook]", { status: "unavailable", httpStatus: 503 });
      for (const [headerSecretPresent, querySecretPresent] of [[true, false], [false, true], [true, true], [false, false]]) {
        const headers: Record<string, string> = headerSecretPresent ? { "x-webhook-secret": wrongSecret } : {};
        const query = querySecretPresent ? `?secret=${wrongSecret}` : "";
        const response = await handlePluggyWebhook(makeRequest(privateBody, headers, query), secret, deps);
        expect(response.status).toBe(401);
        expect(warn).toHaveBeenLastCalledWith("[pluggy-webhook]", { status: "unauthorized", headerSecretPresent });
      }
      const auth = { "x-webhook-secret": secret };
      for (const body of [privateBody, JSON.stringify({ event: 42, itemId: privateItem }), JSON.stringify({ event: "item/updated" })]) {
        expect((await handlePluggyWebhook(makeRequest(body, auth), secret, deps)).status).toBe(400);
        expect(warn).toHaveBeenLastCalledWith("[pluggy-webhook]", { status: "invalid_request", httpStatus: 400 });
      }
      expect((await handlePluggyWebhook(makeRequest(privateBody, { ...auth, "content-length": "20000" }), secret, deps)).status).toBe(413);
      expect(warn).toHaveBeenLastCalledWith("[pluggy-webhook]", { status: "invalid_request", httpStatus: 413 });
      await handlePluggyWebhook(request({ event: "item/waiting_user_input", eventId: "123456789012-private-tail", itemId: privateItem, extra: privateBody }), secret, deps);
      expect(info).toHaveBeenCalledWith("[pluggy-webhook]", { status: "received", event: "item/waiting_user_input", eventId: "123456789012" });
      expect(info).toHaveBeenCalledWith("[pluggy-webhook]", { status: "ignored", event: "item/waiting_user_input" });
      mocks.findConnection.mockResolvedValue(null);
      await handlePluggyWebhook(request(updated("received-ok-event", privateItem)), secret, deps);
      expect(info).toHaveBeenCalledWith("[pluggy-webhook]", { status: "received", event: "item/updated", eventId: "received-ok-" });
      const logs = JSON.stringify([...info.mock.calls, ...warn.mock.calls, ...error.mock.calls]);
      for (const value of [secret, wrongSecret, privateItem, privateBody, "private-tail"]) expect(logs).not.toContain(value);
    } finally { info.mockRestore(); warn.mockRestore(); error.mockRestore(); }
  });
});

 describe("diagnostico item_unknown", () => {
  it.each([
    { owner: null, clientUserId: null, expected: { itemHashKnown: false, clientUserIdPresent: false } },
    { owner: "private-owner", clientUserId: "private-other", expected: { itemHashKnown: true, clientUserIdPresent: true, clientUserIdMatchesOwner: false } },
    { owner: "private-owner", clientUserId: "private-owner", expected: { itemHashKnown: true, clientUserIdPresent: true, clientUserIdMatchesOwner: true } },
    { owner: "private-owner", clientUserId: null, expected: { itemHashKnown: true, clientUserIdPresent: false, clientUserIdMatchesOwner: false } },
  ])("loga apenas booleanos: $expected", async ({ owner, clientUserId, expected }) => {
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    try {
      mocks.findConnection.mockResolvedValue(null);
      mocks.owner.mockResolvedValueOnce(owner ? [{ userId: owner }] : []);
      const response = await handlePluggyWebhook(request({ event: "item/updated", itemId: "private-item", clientUserId }), secret, deps);
      expect(response.status).toBe(200);
      expect(log).toHaveBeenCalledWith("[pluggy-webhook]", { event: "item/updated", status: "item_unknown", fallbackTried: true, ...expected });
      expect(mocks.select).toHaveBeenCalledTimes(1);
      expect(mocks.owner).toHaveBeenCalledWith(1);
      const logs = JSON.stringify(log.mock.calls);
      for (const value of ["private-item", "private-owner", "private-other", "hash:private-item", secret]) expect(logs).not.toContain(value);
    } finally { log.mockRestore(); }
  });
  it("nao consulta dono por hash no caminho feliz", async () => {
    mocks.findConnection.mockResolvedValue({ id: "conn-happy", userId: "owner" });
    expect((await handlePluggyWebhook(request(updated("happy-no-diagnostic")), secret, deps)).status).toBe(202);
    expect(mocks.select).not.toHaveBeenCalled();
  });
  it("falha na consulta extra responde 500 sem logar erro sensivel", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      mocks.findConnection.mockResolvedValue(null);
      mocks.owner.mockRejectedValueOnce(new Error("private-hash"));
      expect((await handlePluggyWebhook(request(updated("diagnostic-error")), secret, deps)).status).toBe(500);
      expect(log).toHaveBeenCalledWith("[pluggy-webhook]", { event: "item/updated", status: "lookup_failed" });
      expect(JSON.stringify(log.mock.calls)).not.toContain("private-hash");
    } finally { log.mockRestore(); }
  });
});

 describe("fallback por envelope", () => {
  const fallbackDeps = { schedule: deps.schedule };
  const candidate = { id: "private-connection", userId: "private-owner", itemIdEnvelope: "private-envelope" };
  it("hash correto nao decifra nem consulta candidatos", async () => {
    mocks.owner.mockResolvedValueOnce([candidate]);
    expect((await handlePluggyWebhook(request(updated("hash-ok", "private-item")), secret, fallbackDeps)).status).toBe(202);
    expect(mocks.owner).toHaveBeenCalledTimes(1);
    expect(mocks.owner).toHaveBeenCalledWith(10);
    expect(mocks.decrypt).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });
  it.each([false, true])("encontra envelope e tenta corrigir hash mesmo com falha de update=%s", async failRepair => {
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      mocks.owner.mockResolvedValueOnce([]).mockResolvedValueOnce([candidate]);
      mocks.decrypt.mockReturnValueOnce("private-item");
      if (failRepair) mocks.repair.mockRejectedValueOnce(new Error("private-repair-error"));
      const body = { event: "item/updated", eventId: `fallback-${failRepair}`, itemId: "private-item" };
      expect((await handlePluggyWebhook(request(body), secret, fallbackDeps)).status).toBe(202);
      expect(mocks.owner).toHaveBeenNthCalledWith(2, 100);
      expect(mocks.where).toHaveBeenCalledTimes(2);
      expect(mocks.decrypt).toHaveBeenCalledWith(candidate.itemIdEnvelope, candidate.userId, "itemId");
      expect(mocks.repair).toHaveBeenCalledWith({ itemIdHash: "hash:private-item" }, expect.anything());
      const { PgDialect } = await import("drizzle-orm/pg-core");
      expect(new PgDialect().sqlToQuery(mocks.repair.mock.calls[0][1]).params).toEqual([candidate.id, candidate.userId]);
      expect(log).toHaveBeenCalledWith("[pluggy-webhook]", { status: "item_matched_by_envelope" });
      const logs = JSON.stringify([...log.mock.calls, ...warn.mock.calls]);
      for (const value of [candidate.id, candidate.userId, candidate.itemIdEnvelope, "private-item", "hash:private-item", "private-repair-error"]) expect(logs).not.toContain(value);
    } finally { log.mockRestore(); warn.mockRestore(); }
  });
  it("ignora envelope invalido e compara os seguintes sem filtrar por usuario", async () => {
    mocks.owner.mockResolvedValueOnce([]).mockResolvedValueOnce([{ ...candidate, itemIdEnvelope: "invalid" }, candidate]);
    mocks.decrypt.mockImplementationOnce(() => { throw new Error("invalid-envelope-secret"); }).mockReturnValueOnce("private-item");
    expect((await handlePluggyWebhook(request(updated("invalid-then-match", "private-item", "foreign-owner")), secret, fallbackDeps)).status).toBe(202);
    expect(mocks.decrypt).toHaveBeenCalledTimes(2);
    expect(mocks.where).toHaveBeenCalledTimes(2);
  });
  it("percorre todos os lotes ordenados quando ha mais de 100 conexoes", async () => {
    const firstBatch = Array.from({ length: 100 }, (_, i) => ({
      id: `conn-${String(i).padStart(3, "0")}`,
      userId: "other-owner",
      itemIdEnvelope: `env-${i}`,
    }));
    const secondBatch = [candidate];
    mocks.owner.mockResolvedValueOnce([]).mockResolvedValueOnce(firstBatch).mockResolvedValueOnce(secondBatch);
    mocks.decrypt.mockImplementation((env: string) => (env === candidate.itemIdEnvelope ? "private-item" : "other-item"));
    const res = await handlePluggyWebhook(request(updated("multi-batch", "private-item")), secret, fallbackDeps);
    expect(res.status).toBe(202);
    expect(mocks.owner).toHaveBeenCalledTimes(3);
    expect(mocks.decrypt).toHaveBeenCalledTimes(101);
  });
  it("clientUserId estrangeiro não impede achar o dono único pelo envelope", () => {
    expect(pickOpenFinanceConnection([{ userId: "owner" }], "foreign")).toEqual({ userId: "owner" });
    expect(pickOpenFinanceConnection([{ userId: "owner" }], null)).toEqual({ userId: "owner" });
  });
  it("sem desempate com dois donos devolve null (não escolhe ao acaso)", () => {
    expect(pickOpenFinanceConnection([{ userId: "a" }, { userId: "b" }], null)).toBeNull();
    expect(pickOpenFinanceConnection([{ userId: "a" }, { userId: "b" }], "foreign")).toBeNull();
    expect(pickOpenFinanceConnection([{ userId: "a" }, { userId: "b" }], "b")).toEqual({ userId: "b" });
  });
  it("sem correspondencia mantem item_unknown sem vazar envelope ou ids", async () => {
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    try {
      mocks.owner.mockResolvedValueOnce([]).mockResolvedValueOnce([candidate, candidate]).mockResolvedValueOnce([]);
      mocks.decrypt.mockReturnValueOnce("different-item").mockImplementationOnce(() => { throw new Error("private-invalid-envelope"); });
      const response = await handlePluggyWebhook(request({ event: "item/updated", itemId: "private-item" }), secret, fallbackDeps);
      expect(await response.json()).toMatchObject({ ignored: true });
      expect(log).toHaveBeenCalledWith("[pluggy-webhook]", { event: "item/updated", status: "item_unknown", fallbackTried: true, itemHashKnown: false, clientUserIdPresent: false });
      expect(mocks.update).not.toHaveBeenCalled();
      const logs = JSON.stringify(log.mock.calls);
      for (const value of [candidate.id, candidate.userId, candidate.itemIdEnvelope, "private-item", "different-item", "private-invalid-envelope"]) expect(logs).not.toContain(value);
    } finally { log.mockRestore(); }
  });
});

describe("webhook Pluggy: assinatura HMAC X-Pluggy-Signature", () => {
  const currentSecret = "signing-current-secret";
  const previousSecret = "signing-previous-secret";
  const fixedNowMs = 1_700_000_000_000;
  const fixedNowSec = Math.floor(fixedNowMs / 1000);

  function signPayload(rawBody: string, signingSecret: string, timestampSec: number = fixedNowSec): string {
    const v1 = createHmac("sha256", signingSecret).update(`${timestampSec}.${rawBody}`).digest("hex");
    return `t=${timestampSec},v1=${v1}`;
  }

  function hmacRequest(body: unknown, signature?: string) {
    const rawBody = JSON.stringify(body);
    return new Request("https://app.test/api/open-finance/webhook", {
      method: "POST",
      headers: signature ? { "x-pluggy-signature": signature } : {},
      body: rawBody,
    });
  }

  it("aceita assinatura válida, agenda sync e aceita rotação com secret anterior", async () => {
    mocks.findConnection.mockResolvedValue({ id: "conn-hmac", userId: "owner-1" });
    const payload1 = updated("hmac-ok-1");
    const sig1 = signPayload(JSON.stringify(payload1), currentSecret);
    const res1 = await handlePluggyWebhook(
      hmacRequest(payload1, sig1),
      { webhookSecret: secret, signingSecrets: [currentSecret, previousSecret] },
      { ...deps, now: () => fixedNowMs },
    );
    expect(res1.status).toBe(202);
    expect(scheduled).toHaveLength(1);

    const payload2 = updated("hmac-ok-prev");
    const sig2 = signPayload(JSON.stringify(payload2), previousSecret);
    const res2 = await handlePluggyWebhook(
      hmacRequest(payload2, sig2),
      { webhookSecret: secret, signingSecrets: [currentSecret, previousSecret] },
      { ...deps, now: () => fixedNowMs },
    );
    expect(res2.status).toBe(202);
    expect(scheduled).toHaveLength(2);
  });

  it("rejeita assinatura ausente, inválida ou expirada (> 5 min) mesmo com x-webhook-secret", async () => {
    const payload = updated("hmac-bad");
    const rawBody = JSON.stringify(payload);
    const config = { webhookSecret: secret, signingSecrets: [currentSecret] };

    const missing = await handlePluggyWebhook(
      new Request("https://app.test/api/open-finance/webhook", {
        method: "POST",
        headers: { "x-webhook-secret": secret },
        body: rawBody,
      }),
      config,
      { ...deps, now: () => fixedNowMs },
    );
    expect(missing.status).toBe(401);

    const invalid = await handlePluggyWebhook(
      hmacRequest(payload, `t=${fixedNowSec},v1=${"0".repeat(64)}`),
      config,
      { ...deps, now: () => fixedNowMs },
    );
    expect(invalid.status).toBe(401);

    const expired = await handlePluggyWebhook(
      hmacRequest(payload, signPayload(rawBody, currentSecret, fixedNowSec - 301)),
      config,
      { ...deps, now: () => fixedNowMs },
    );
    expect(expired.status).toBe(401);

    const futureExpired = await handlePluggyWebhook(
      hmacRequest(payload, signPayload(rawBody, currentSecret, fixedNowSec + 301)),
      config,
      { ...deps, now: () => fixedNowMs },
    );
    expect(futureExpired.status).toBe(401);
    expect(mocks.findConnection).not.toHaveBeenCalled();
  });

  it("sem signing secrets configurados mantém fallback via x-webhook-secret", async () => {
    mocks.findConnection.mockResolvedValue({ id: "conn-fallback", userId: "owner-1" });
    const res = await handlePluggyWebhook(
      request(updated("fallback-ok")),
      { webhookSecret: secret, signingSecrets: [undefined, ""] },
      deps,
    );
    expect(res.status).toBe(202);
  });
});

describe("webhook Pluggy: Zero-Trust Callback-Verify", () => {
  const callbackConfig = { allowCallbackVerify: true };
  const callbackRequest = (body: unknown, headers: Record<string, string> = {}) =>
    new Request("https://app.test/api/open-finance/webhook", {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });

  it("aplica rate limit por IP (429 com Retry-After) sem vazar IP nos logs", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const checkRateLimit = vi.fn().mockResolvedValueOnce({ allowed: false, retryAfterSeconds: 42 });
      const res = await handlePluggyWebhook(
        callbackRequest(updated("cb-ip-429"), { "x-forwarded-for": "203.0.113.77, 10.0.0.1" }),
        callbackConfig,
        { ...deps, checkRateLimit },
      );
      expect(res.status).toBe(429);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(res.headers.get("retry-after")).toBe("42");
      expect(checkRateLimit).toHaveBeenCalledWith(expect.stringMatching(/^pluggy-webhook:ip:[0-9a-f]{16}$/), 30, 60_000);
      expect(mocks.findConnection).not.toHaveBeenCalled();
      expect(JSON.stringify(warn.mock.calls)).not.toContain("203.0.113.77");
    } finally {
      warn.mockRestore();
    }
  });

  it("aplica rate limit por conexão (202 { ok: true }) sem chamar Pluggy", async () => {
    mocks.findConnection.mockResolvedValue({ id: "conn-rl", userId: "owner-1" });
    const checkRateLimit = vi.fn()
      .mockResolvedValueOnce({ allowed: true })
      .mockResolvedValueOnce({ allowed: false, retryAfterSeconds: 15 });
    const res = await handlePluggyWebhook(
      callbackRequest(updated("cb-conn-rl")),
      callbackConfig,
      { ...deps, checkRateLimit },
    );
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ ok: true });
    expect(checkRateLimit).toHaveBeenNthCalledWith(2, "pluggy-webhook:conn:conn-rl", 3, 60_000);
    expect(scheduled).toHaveLength(0);
    expect(mocks.sync).not.toHaveBeenCalled();
  });

  it("itemId desconhecido usa allowEnvelopeScan: false e responde 202 { ok: true } sem consulta extra", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    try {
      mocks.findConnection.mockResolvedValue(null);
      const checkRateLimit = vi.fn().mockResolvedValue({ allowed: true });
      const res = await handlePluggyWebhook(
        callbackRequest(updated("cb-unknown", "unknown-item")),
        callbackConfig,
        { ...deps, checkRateLimit },
      );
      expect(res.status).toBe(202);
      expect(await res.json()).toEqual({ ok: true });
      expect(mocks.findConnection).toHaveBeenCalledWith("unknown-item", "owner-1", { allowEnvelopeScan: false });
      expect(mocks.select).not.toHaveBeenCalled();
      expect(info).toHaveBeenCalledWith("[pluggy-webhook]", {
        event: "item/updated",
        status: "item_unknown",
        mode: "callback_verify",
      });
    } finally {
      info.mockRestore();
    }
  });

  it("dependencies.findConnection com allowEnvelopeScan: false não decifra envelopes e responde 202 { ok: true }", async () => {
    mocks.owner.mockResolvedValueOnce([]);
    const checkRateLimit = vi.fn().mockResolvedValue({ allowed: true });
    const res = await handlePluggyWebhook(
      callbackRequest(updated("cb-no-scan", "missing-item")),
      callbackConfig,
      { schedule: deps.schedule, checkRateLimit },
    );
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ ok: true });
    expect(mocks.owner).toHaveBeenCalledTimes(1);
    expect(mocks.decrypt).not.toHaveBeenCalled();
  });

  it("item/error em callback-verify agenda verificação real com onlyIfNewer: true sem chamar markConnectionError", async () => {
    mocks.findConnection.mockResolvedValue({ id: "conn-err", userId: "owner-1" });
    mocks.sync.mockResolvedValue({ error: "login error", status: "ERROR", imported: 0, accounts: [] });
    const checkRateLimit = vi.fn().mockResolvedValue({ allowed: true });
    const res = await handlePluggyWebhook(
      callbackRequest({ event: "item/error", eventId: "cb-err-1", itemId: "item-1", error: { code: "LOGIN_ERROR" } }),
      callbackConfig,
      { ...deps, checkRateLimit },
    );
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ ok: true });
    expect(mocks.markError).not.toHaveBeenCalled();
    expect(scheduled).toHaveLength(1);
    await scheduled[0]!();
    expect(mocks.sync).toHaveBeenCalledWith("owner-1", "conn-err", "webhook", { onlyIfNewer: true });
  });

  it("item/error em callback-verify com up_to_date deduplica (202 { ok: true }) sem retry nem notificação", async () => {
    mocks.findConnection.mockResolvedValue({ id: "conn-err-up", userId: "owner-1" });
    mocks.sync.mockResolvedValue({ skipped: true, status: "UPDATED", reason: "up_to_date", imported: 0, accounts: [] });
    const wait = vi.fn().mockResolvedValue(undefined);
    const checkRateLimit = vi.fn().mockResolvedValue({ allowed: true });
    const body = { event: "item/error", eventId: "cb-err-up-1", itemId: "item-1", error: { code: "LOGIN_ERROR" } };
    const res = await handlePluggyWebhook(
      callbackRequest(body),
      callbackConfig,
      { ...deps, wait, checkRateLimit },
    );
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ ok: true });
    await scheduled[0]!();
    expect(mocks.sync).toHaveBeenCalledWith("owner-1", "conn-err-up", "webhook", { onlyIfNewer: true });
    expect(wait).not.toHaveBeenCalled();
    expect(mocks.dispatch).not.toHaveBeenCalled();

    const dup = await handlePluggyWebhook(
      callbackRequest(body),
      callbackConfig,
      { ...deps, wait, checkRateLimit },
    );
    expect(dup.status).toBe(202);
    expect(await dup.json()).toEqual({ ok: true });
    expect(scheduled).toHaveLength(1);
  });

  it("item/updated com onlyIfNewer: true e up_to_date deduplica (202 { ok: true }) sem retry de 5s e sem notificação", async () => {
    mocks.findConnection.mockResolvedValue({ id: "conn-up", userId: "owner-1" });
    mocks.sync.mockResolvedValue({ skipped: true, status: "UPDATED", reason: "up_to_date", imported: 0, accounts: [] });
    const wait = vi.fn().mockResolvedValue(undefined);
    const checkRateLimit = vi.fn().mockResolvedValue({ allowed: true });
    const body = updated("cb-up-to-date");
    const res = await handlePluggyWebhook(
      callbackRequest(body),
      callbackConfig,
      { ...deps, wait, checkRateLimit },
    );
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ ok: true });
    await scheduled[0]!();
    expect(mocks.sync).toHaveBeenCalledTimes(1);
    expect(mocks.sync).toHaveBeenCalledWith("owner-1", "conn-up", "webhook", { onlyIfNewer: true });
    expect(wait).not.toHaveBeenCalled();
    expect(mocks.dispatch).not.toHaveBeenCalled();

    const dup = await handlePluggyWebhook(
      callbackRequest(body),
      callbackConfig,
      { ...deps, wait, checkRateLimit },
    );
    expect(dup.status).toBe(202);
    expect(await dup.json()).toEqual({ ok: true });
    expect(scheduled).toHaveLength(1);
  });

  it("rejeita x-webhook-secret errado ou sem webhookSecret configurado mesmo com allowCallbackVerify", async () => {
    const wrongWithSecret = await handlePluggyWebhook(
      callbackRequest(updated("cb-401-a"), { "x-webhook-secret": "wrong" }),
      { webhookSecret: secret, allowCallbackVerify: true },
      deps,
    );
    expect(wrongWithSecret.status).toBe(401);

    const headerWithoutSecret = await handlePluggyWebhook(
      callbackRequest(updated("cb-401-b"), { "x-webhook-secret": "anything" }),
      { allowCallbackVerify: true },
      deps,
    );
    expect(headerWithoutSecret.status).toBe(401);
    expect(mocks.findConnection).not.toHaveBeenCalled();
  });

  it("mantém validação estrita de X-Pluggy-Signature mesmo com allowCallbackVerify: true", async () => {
    const res = await handlePluggyWebhook(
      callbackRequest(updated("cb-hmac-strict")),
      { signingSecrets: ["signing-secret"], allowCallbackVerify: true },
      deps,
    );
    expect(res.status).toBe(401);
    expect(mocks.findConnection).not.toHaveBeenCalled();
  });
});
