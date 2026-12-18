"use client";

import { translatePlanning } from "@/lib/i18n/dictionaries/planning";
import { useLocale } from "@/lib/i18n/context";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  CreditCard,
  Key,
  Lock,
  Plus,
  ReceiptText,
  RefreshCw,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/sheet";
import { formatCents } from "@/lib/money";
import { Field, Input, Select } from "@/components/ui/field";
import {
  connectPluggyItem,
  deleteAllOpenFinanceData,
  discoverOpenFinanceAccounts,
  getOpenFinanceDeletionCounts,
  getPluggyConnectToken,
  linkOpenFinanceAccount,
  removeOpenFinanceConnection,
  removeOpenFinanceCredentials,
  saveOpenFinanceCredentials,
  triggerPluggyConnectionRefresh,
} from "@/server/actions/open-finance";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useUsageProfile } from "@/components/usage-profile";
import { canUseCapability } from "@/lib/usage-profile";
import { PluggyCredentialsGuide } from "./pluggy-guide";
import { PluggyGuideDisclosure } from "./pluggy-guide-disclosure";
import { isOpenFinanceActive } from "../connections-status";

type Setup = Awaited<ReturnType<typeof import("@/server/actions/open-finance").getOpenFinanceSetup>>;
type Remote = { id: string; name: string; type: "BANK" | "CREDIT" | "INVESTMENT"; currency: string };

type ActiveSheet = "accounts" | "sync_details" | "manage" | "credentials" | null;
type RemoteRefreshFeedback =
  | { ok: true; message: string; status: string; executionStatus: string | null }
  | { ok: false; error: string; httpStatus?: number; code?: string; providerMessage?: string };

interface PluggyConnectInstance {
  init: () => void;
}

type PluggyConnectConstructor = new (options: {
  connectToken: string;
  includeSandbox?: boolean;
  onSuccess?: (data: { item: { id: string } }) => void | Promise<void>;
  onError?: (error: unknown) => void;
  onClose?: () => void;
}) => PluggyConnectInstance;

declare global {
  interface Window {
    PluggyConnect?: PluggyConnectConstructor;
  }
}

export function IntegrationPanel({ initial, userId }: { initial: Setup; userId: string }) {
  const locale = useLocale();
  const manualEntry = canUseCapability(useUsageProfile(), "manual-entry");
  const router = useRouter();
  const confirm = useConfirm();

  const [setup, setSetup] = useState(initial);
  const [connectionId, setConnectionId] = useState(initial.connections[0]?.id ?? "");
  const [remote, setRemote] = useState<Remote[]>([]);
  const [remoteSelection, setRemoteSelection] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [pastedItemId, setPastedItemId] = useState("");
  const [busy, setBusy] = useState(false);
  const [refreshingRemote, setRefreshingRemote] = useState(false);
  const [remoteRefreshFeedback, setRemoteRefreshFeedback] = useState<RemoteRefreshFeedback | null>(null);
  const [activeSheet, setActiveSheet] = useState<ActiveSheet>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Apply refreshed server setup props and repair a connection selection that no longer exists.
    setSetup(initial);
    if (!initial.connections.some((c) => c.id === connectionId)) {
      setConnectionId(initial.connections[0]?.id ?? "");
      setRemote([]);
      setRemoteRefreshFeedback(null);
    }
  }, [initial, connectionId]);

  const activeConnection = setup.connections.find((c) => c.id === connectionId) ?? setup.connections[0];

  async function handleSaveCredentials(form: FormData, formElement?: HTMLFormElement) {
    setBusy(true);
    setMessage("");
    const clientId = String(form.get("clientId") ?? "");
    const clientSecret = String(form.get("clientSecret") ?? "");
    const res = await saveOpenFinanceCredentials({ clientId, clientSecret });
    setBusy(false);
    if (res.error) {
      return setMessage(res.error);
    }
    formElement?.reset();
    setActiveSheet(null);
    setMessage(translatePlanning(locale, "Credenciais da Pluggy salvas e validadas com sucesso!"));
    router.refresh();
  }

  async function handleTriggerPluggyRefresh() {
    if (!activeConnection?.id || refreshingRemote) return;
    setRefreshingRemote(true);
    setRemoteRefreshFeedback(null);
    try {
      const res = await triggerPluggyConnectionRefresh({ connectionId: activeConnection.id });
      if ("ok" in res && res.ok) {
        setRemoteRefreshFeedback({
          ok: true,
          message: res.message,
          status: res.status,
          executionStatus: res.executionStatus,
        });
      } else {
        setRemoteRefreshFeedback({
          ok: false,
          error: "error" in res && res.error ? res.error : translatePlanning(locale, "Não foi possível solicitar atualização na Pluggy."),
          ...("httpStatus" in res && typeof res.httpStatus === "number" ? { httpStatus: res.httpStatus } : {}),
          ...("code" in res && typeof res.code === "string" ? { code: res.code } : {}),
          ...("providerMessage" in res && typeof res.providerMessage === "string" ? { providerMessage: res.providerMessage } : {}),
        });
      }
    } catch (error) {
      setRemoteRefreshFeedback({
        ok: false,
        error: error instanceof Error ? error.message : translatePlanning(locale, "Não foi possível solicitar atualização na Pluggy."),
      });
    } finally {
      setRefreshingRemote(false);
    }
  }

  function loadPluggySdk(): Promise<PluggyConnectConstructor> {
    if (typeof window !== "undefined" && window.PluggyConnect) {
      return Promise.resolve(window.PluggyConnect);
    }
    return new Promise((resolve, reject) => {
      const existing = document.querySelector('script[src*="pluggy-connect"]');
      if (existing) {
        existing.addEventListener("load", () => {
          if (window.PluggyConnect) resolve(window.PluggyConnect);
          else reject(new Error(translatePlanning(locale, "PluggyConnect não disponível após carregamento.")));
        });
        existing.addEventListener("error", () => reject(new Error(translatePlanning(locale, "Falha ao carregar o script do widget Pluggy Connect."))));
        return;
      }
      const script = document.createElement("script");
      script.src = "https://cdn.pluggy.ai/pluggy-connect/latest/pluggy-connect.js";
      script.async = true;
      script.onload = () => {
        if (window.PluggyConnect) resolve(window.PluggyConnect);
        else reject(new Error(translatePlanning(locale, "PluggyConnect não disponível após carregamento.")));
      };
      script.onerror = () => reject(new Error(translatePlanning(locale, "Falha ao carregar o widget do Pluggy Connect. Verifique sua conexão ou se algum bloqueador de scripts está ativo.")));
      document.body.appendChild(script);
    });
  }

  async function handleLinkPastedItem() {
    const itemId = pastedItemId.trim();
    if (!itemId) return setMessage(translatePlanning(locale, "Cole um itemId antes de vincular."));
    setBusy(true);
    setMessage("");
    const connectRes = await connectPluggyItem({ itemId });
    setBusy(false);
    if (connectRes.error) {
      setMessage(connectRes.error);
    } else {
      setPastedItemId("");
      setMessage(translatePlanning(locale, "Conexão autorizada. As atualizações chegarão automaticamente via webhook da Pluggy."));
      router.refresh();
    }
  }

  async function handleOpenConnect() {
    setBusy(true);
    setMessage("");
    try {
      const tokenRes = await getPluggyConnectToken();
      if (tokenRes.error || !tokenRes.connectToken) {
        setBusy(false);
        return setMessage(tokenRes.error ?? translatePlanning(locale, "Não foi possível obter o token de conexão."));
      }

      const PluggyConnect = await loadPluggySdk();
      const pluggyConnect = new PluggyConnect({
        connectToken: tokenRes.connectToken,
        includeSandbox: false,
        onSuccess: async (data: { item: { id: string } }) => {
          setMessage(translatePlanning(locale, "Conta conectada! Sincronizando dados..."));
          setBusy(true);
          const connectRes = await connectPluggyItem({ itemId: data.item.id });
          setBusy(false);
          if (connectRes.error) {
            setMessage(connectRes.error);
          } else {
            setMessage(translatePlanning(locale, "Conexão autorizada. As atualizações chegarão automaticamente via webhook da Pluggy."));
            router.refresh();
          }
        },
        onError: () => {
          setMessage(translatePlanning(locale, "Conexão cancelada ou não concluída no banco."));
          setBusy(false);
        },
        onClose: () => {
          setBusy(false);
        },
      });
      pluggyConnect.init();
    } catch (err) {
      setBusy(false);
      setMessage(err instanceof Error ? err.message : translatePlanning(locale, "Erro ao abrir o widget do Pluggy Connect."));
    }
  }

  async function loadAccounts() {
    if (!activeConnection?.id) return;
    setBusy(true);
    const result = await discoverOpenFinanceAccounts(activeConnection.id);
    setBusy(false);
    if (result.error) setMessage(result.error);
    else {
      setRemote(result.accounts ?? []);
      setRemoteSelection({});
    }
  }

  async function readDeletionCounts(id: string) {
    setBusy(true);
    const result = await getOpenFinanceDeletionCounts({ connectionId: id });
    setBusy(false);
    if (result.error) {
      setMessage(result.error);
      return null;
    }
    return result;
  }

  async function deleteAll(c: Setup["connections"][number]) {
    const counts = await readDeletionCounts(c.id);
    if (!counts) return;

    const ok = await confirm({
      title: translatePlanning(locale, "Excluir dados importados da Pluggy de \"{0}\"?", c.label || translatePlanning(locale, "esta conexão")),
      description: translatePlanning(locale, "Serão apagados {0} lançamentos importados via Open Finance, {1} faturas e {2} bloqueios. Lançamentos manuais e arquivos CSV/OFX continuam intactos.", counts.transactions, counts.invoices, counts.tombstones),
      confirmLabel: translatePlanning(locale, "Excluir dados importados da Pluggy"),
      tone: "danger",
    });
    if (!ok) return;

    setBusy(true);
    const result = await deleteAllOpenFinanceData({ connectionId: c.id, confirmation: "EXCLUIR DADOS PLUGGY" });
    setBusy(false);

    if (!("transactions" in result)) {
      setMessage(result.error);
      return;
    }

    setActiveSheet(null);
    setMessage(translatePlanning(locale, "{0} lançamento(s), {1} fatura(s) e {2} bloqueio(s) excluídos com sucesso.", result.transactions, result.invoices, result.tombstones));
    router.refresh();
  }

  async function removeConnection(c: Setup["connections"][number], deleteImported: boolean) {
    const counts = await readDeletionCounts(c.id);
    if (!counts) return;

    const description = deleteImported
      ? translatePlanning(locale, "A conexão \"{0}\" será removida e serão apagados {1} lançamentos importados via Open Finance, {2} faturas e {3} bloqueios. Lançamentos manuais e arquivos CSV/OFX continuam intactos. As contas locais voltarão ao modo manual.", c.label || "sem nome", counts.transactions, counts.invoices, counts.tombstones)
      : translatePlanning(locale, "A conexão \"{0}\" será desvinculada, mas {1} lançamentos importados via Open Finance serão mantidos no seu histórico. {2} faturas e o vínculo da conexão serão removidos. Bloqueios de reimportação continuarão ativos. As contas locais voltarão ao modo manual. Lançamentos manuais e arquivos CSV/OFX continuam intactos.", c.label || "sem nome", counts.transactions, counts.invoices);

    const ok = await confirm({
      title: deleteImported
        ? translatePlanning(locale, "Remover conexão e excluir lançamentos Pluggy?")
        : translatePlanning(locale, "Remover conexão e manter lançamentos?"),
      description,
      confirmLabel: deleteImported ? translatePlanning(locale, "Remover conexão e excluir lançamentos Pluggy") : translatePlanning(locale, "Remover conexão e manter lançamentos"),
      tone: "danger",
    });
    if (!ok) return;

    setBusy(true);
    const result = await removeOpenFinanceConnection({
      connectionId: c.id,
      confirmation: "REMOVER CONEXAO",
      deleteImported,
    });
    setBusy(false);

    if (!("deletedTransactions" in result)) {
      setMessage(result.error);
      return;
    }

    setActiveSheet(null);
    setMessage(
      deleteImported
        ? translatePlanning(locale, "Conexão removida com sucesso e {0} lançamento(s) apagados.", result.deletedTransactions)
        : translatePlanning(locale, "Conexão removida com sucesso. Os lançamentos importados foram preservados no histórico."),
    );
    router.refresh();
  }

  async function removeCredentials() {
    const ok = await confirm({
      title: translatePlanning(locale, "Remover as credenciais Pluggy?"),
      description: translatePlanning(locale, "O Client ID e o Client Secret cifrados serão apagados. Esta ação só é permitida quando não há conexões cadastradas."),
      confirmLabel: translatePlanning(locale, "Remover credenciais"),
      tone: "danger",
    });
    if (!ok) return;

    setBusy(true);
    const result = await removeOpenFinanceCredentials({ confirmation: "REMOVER CREDENCIAIS" });
    setBusy(false);
    setActiveSheet(null);
    setMessage(result.error ? result.error : translatePlanning(locale, "Credenciais removidas com sucesso."));
    router.refresh();
  }

  const hasConnections = setup.connections.length > 0;
  const linkedAccountsCount = setup.accounts.filter((a) => a.financeMode === "integracao").length;

  return (
    <div className="max-w-2xl space-y-6">
      {/* Mensagem de Feedback */}
      {message ? (
        <div
          role="status"
          className={`flex items-center justify-between gap-3 rounded-xl p-3.5 text-xs ${
            message.toLowerCase().includes("erro") ||
            message.toLowerCase().includes("falha") ||
            message.toLowerCase().includes("confira")
              ? "bg-[var(--out-soft)] border border-[var(--line-strong)] text-[var(--text-out)]"
              : "bg-[var(--in-soft)] border border-[var(--line-strong)] text-[var(--text-in)]"
          }`}
        >
          <span>{message}</span>
          <button
            type="button"
            onClick={() => setMessage("")}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg hover:bg-white/5"
            aria-label={translatePlanning(locale, "Dispensar aviso")}
          >
            <X className="size-4" />
          </button>
        </div>
      ) : null}

      {!setup.credentialConfigured ? (
        /* Estado sem credenciais: Formulário para configurar Pluggy */
        <section className="space-y-6 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 md:p-6">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2.5">
              <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--surface-2)] text-[var(--text)]">
                <Key className="size-4.5" />
              </div>
              <div>
                <h2 className="text-heading font-semibold text-[var(--text)]">{translatePlanning(locale, "Configurar Pluggy Open Finance")}</h2>
                <p className="text-xs text-[var(--text-muted)]">
                  {translatePlanning(locale, "Confira com a Pluggy se a modalidade da aplicação permite o uso pretendido.")} </p>
              </div>
            </div>
          </div>

          <PluggyGuideDisclosure key={userId} defaultOpen />

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await handleSaveCredentials(new FormData(e.currentTarget), e.currentTarget);
            }}
            className="space-y-4"
          >
            <Field label="Client ID" hint={translatePlanning(locale, "Identificador único da sua aplicação Pluggy")}>
              <Input
                name="clientId"
                required
                placeholder={translatePlanning(locale, "Ex.: 00000000-0000-0000-0000-000000000000")}
                autoComplete="off"
                disabled={busy}
              />
            </Field>

            <Field label="Client Secret" hint={translatePlanning(locale, "Chave secreta da sua aplicação (criptografada no servidor)")}>
              <Input
                name="clientSecret"
                type="password"
                required
                placeholder={translatePlanning(locale, "Ex.: 00000000-0000-0000-0000-000000000000")}
                autoComplete="off"
                disabled={busy}
              />
            </Field>

            <div className="flex items-start gap-2 text-[0.6875rem] text-[var(--text-muted)]">
              <Lock className="size-3.5 shrink-0 mt-0.5 text-[var(--text-muted)]" />
              <span>
                {translatePlanning(locale, "Criptografia AES-256-GCM com chave de ambiente. O Client Secret é validado na Pluggy e nunca é devolvido ao navegador nem exposto em logs.")} </span>
            </div>

            <Button
              type="submit"
              disabled={busy}
              className="min-h-12 w-full sm:w-auto font-medium gap-2"
            >
              <Key className="size-4" />
              {busy ? translatePlanning(locale, "Validando e salvando...") : translatePlanning(locale, "Salvar e validar credenciais")}
            </Button>
          </form>
        </section>
      ) : (
        <>
          {/* Card compacto com status das credenciais */}
          <section className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4 text-xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <CheckCircle2 className="size-4 text-[var(--text-in)] shrink-0" />
              <div className="min-w-0">
                <p className="font-medium text-[var(--text)]">{translatePlanning(locale, "Credenciais Pluggy ativas")}</p>
                <p className="text-[var(--text-muted)] truncate">
                  Client ID: <span className="font-mono text-[var(--text)]">{setup.clientIdMasked ?? "••••"}</span>
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setActiveSheet("credentials")}
                disabled={busy}
                className="min-h-9 text-xs"
              >
                {translatePlanning(locale, "Trocar")} </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void removeCredentials()}
                disabled={busy || setup.connections.length > 0}
                title={
                  setup.connections.length > 0
                    ? translatePlanning(locale, "Remova todas as conexões antes de remover as credenciais")
                    : undefined
                }
                className="min-h-9 text-xs text-[var(--text-out)] hover:bg-[var(--out-soft)] hover:text-[var(--text-out)]"
              >
                {translatePlanning(locale, "Remover")} </Button>
            </div>
          </section>

          <PluggyGuideDisclosure key={userId} defaultOpen={!isOpenFinanceActive(setup.credentialConfigured, setup.connections)} />

          {hasConnections && activeConnection ? (
            <>
              {/* 1. Status Principal & Ação Primária */}
              <section className="space-y-5 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 md:p-6">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span
                        className={`inline-block size-2.5 rounded-full ${
                          activeConnection.status === "UPDATED"
                            ? "bg-[var(--text-in)] shadow-[0_0_8px_rgba(79,214,160,0.4)]"
                            : activeConnection.lastErrorMessage
                            ? "bg-[var(--text-out)] shadow-[0_0_8px_rgba(255,122,107,0.4)]"
                            : "bg-[var(--text-warn)]"
                        }`}
                        aria-hidden="true"
                      />
                      <h2 className="text-heading font-semibold text-[var(--text)] truncate">
                        {activeConnection.label || translatePlanning(locale, "Conexão sem nome")}
                      </h2>
                      <span className="rounded-md border border-[var(--line)] bg-[var(--surface-2)] px-2 py-0.5 text-[0.6875rem] font-medium text-[var(--text-muted)]">
                        {translatePlanning(locale, activeConnection.status)}
                      </span>
                    </div>

                    <p className="text-xs text-[var(--text-muted)]">
                      {activeConnection.lastSyncedAt
                        ? translatePlanning(locale, "Última sincronização: {0}", new Date(activeConnection.lastSyncedAt).toLocaleString(locale === "en" ? "en-US" : "pt-BR"))
                        : translatePlanning(locale, "Nenhuma sincronização concluída")}
                    </p>

                    {activeConnection.consentExpiresAt ? (
                      <p
                        className={`text-xs ${
                          activeConnection.consentExpired
                            ? "font-medium text-[var(--text-out)]"
                            : "text-[var(--text-muted)]"
                        }`}
                      >
                        {activeConnection.consentExpired
                          ? translatePlanning(locale, "Consentimento expirado em {0}", new Date(activeConnection.consentExpiresAt).toLocaleDateString(locale === "en" ? "en-US" : "pt-BR"))
                          : translatePlanning(locale, "Validade do consentimento: {0}", new Date(activeConnection.consentExpiresAt).toLocaleDateString(locale === "en" ? "en-US" : "pt-BR"))}
                      </p>
                    ) : null}

                    {setup.connections.length > 1 ? (
                      <div className="pt-2">
                        <label htmlFor="conn-selector" className="sr-only">{translatePlanning(locale, "Trocar conexão")}</label>
                        <Select
                          id="conn-selector"
                          value={activeConnection.id}
                          onChange={(e) => {
                            setConnectionId(e.target.value);
                            setRemote([]);
                            setRemoteSelection({});
                            setRemoteRefreshFeedback(null);
                          }}
                          className="h-9 min-h-11 text-xs"
                        >
                          {setup.connections.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.label || translatePlanning(locale, "Sem nome")} ({translatePlanning(locale, c.status)})
                            </option>
                          ))}
                        </Select>
                      </div>
                    ) : null}
                  </div>
                </div>

                {activeConnection.pendingResourceTypes && activeConnection.pendingResourceTypes.length > 0 ? (
                  <div className="flex items-start gap-2.5 rounded-xl border border-[var(--line-strong)] bg-[var(--surface-2)] p-3 text-xs text-[var(--text)]">
                    <AlertTriangle className="size-4 shrink-0 mt-0.5 text-[var(--text-warn)]" />
                    <div>
                      <strong className="font-semibold">{translatePlanning(locale, "Autorização pendente no banco")}:</strong>{" "}
                      <span>{translatePlanning(locale, "Falta concluir a autorização no app do banco para: {0}.", activeConnection.pendingResourceTypes.join(", "))}</span>
                    </div>
                  </div>
                ) : null}

                {activeConnection.lastErrorMessage ? (
                  <div className="flex items-start gap-2.5 rounded-xl border border-[var(--line-strong)] bg-[var(--out-soft)] p-3 text-xs text-[var(--text-out)]">
                    <AlertTriangle className="size-4 shrink-0 mt-0.5" />
                    <div>
                      <strong className="font-semibold">{translatePlanning(locale, "Erro na leitura:")}</strong>{" "}
                      <span>{activeConnection.lastErrorMessage}</span>
                    </div>
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void handleTriggerPluggyRefresh()}
                    disabled={refreshingRemote || busy}
                    className="min-h-11 gap-2 text-xs"
                  >
                    <RefreshCw className={`size-3.5 ${refreshingRemote ? "animate-spin" : ""}`} />
                    {refreshingRemote
                      ? translatePlanning(locale, "Solicitando...")
                      : translatePlanning(locale, "Solicitar atualização na Pluggy")}
                  </Button>
                </div>

                {remoteRefreshFeedback ? (
                  remoteRefreshFeedback.ok ? (
                    <div
                      role="status"
                      className="flex items-start gap-2.5 rounded-xl border border-[var(--line-strong)] bg-[var(--in-soft)] p-3 text-xs text-[var(--text-in)]"
                    >
                      <CheckCircle2 className="size-4 shrink-0 mt-0.5" />
                      <div className="min-w-0 space-y-0.5">
                        <p>{remoteRefreshFeedback.message}</p>
                      </div>
                    </div>
                  ) : (
                    <div
                      role="alert"
                      className="flex items-start gap-2.5 rounded-xl border border-[var(--line-strong)] bg-[var(--out-soft)] p-3 text-xs text-[var(--text-out)]"
                    >
                      <AlertTriangle className="size-4 shrink-0 mt-0.5" />
                      <div className="min-w-0 space-y-1">
                        <p>{remoteRefreshFeedback.error}</p>
                        {remoteRefreshFeedback.httpStatus !== undefined || remoteRefreshFeedback.code || remoteRefreshFeedback.providerMessage ? (
                          <p className="font-mono text-[0.6875rem] opacity-90 break-words">
                            {[
                              remoteRefreshFeedback.httpStatus !== undefined ? `HTTP ${remoteRefreshFeedback.httpStatus}` : null,
                              remoteRefreshFeedback.code ?? null,
                            ].filter(Boolean).join(" · ")}
                            {remoteRefreshFeedback.providerMessage ? ` — ${remoteRefreshFeedback.providerMessage}` : ""}
                          </p>
                        ) : null}
                      </div>
                    </div>
                  )
                ) : null}
              </section>

              {/* 2. Menu Secundário: Linhas de Navegação para Sheets */}
              <section className="overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--surface)]">
                <div className="divide-y divide-[var(--line)]">
                  {/* Contas Vinculadas */}
                  <button
                    type="button"
                    onClick={() => {
                      setActiveSheet("accounts");
                      if (remote.length === 0) void loadAccounts();
                    }}
                    className="flex w-full items-center justify-between gap-3 p-4 text-left transition hover:bg-[var(--surface-2)] min-h-14"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--surface-2)] text-[var(--text)]">
                        <CreditCard className="size-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[var(--text)]">{translatePlanning(locale, "Contas vinculadas")}</p>
                        <p className="text-xs text-[var(--text-muted)] truncate">
                          {linkedAccountsCount > 0
                            ? translatePlanning(locale, "{0} conta(s) em sincronização automática", linkedAccountsCount)
                            : translatePlanning(locale, "Nenhuma conta local associada à Pluggy")}
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="size-4 shrink-0 text-[var(--text-muted)]" />
                  </button>

                  {/* Faturas e Resumo de Sincronização */}
                  <button
                    type="button"
                    onClick={() => setActiveSheet("sync_details")}
                    className="flex w-full items-center justify-between gap-3 p-4 text-left transition hover:bg-[var(--surface-2)] min-h-14"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--surface-2)] text-[var(--text)]">
                        <ReceiptText className="size-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[var(--text)]">{translatePlanning(locale, "Histórico e faturas")}</p>
                        <p className="text-xs text-[var(--text-muted)] truncate">
                          {setup.invoices.length > 0
                            ? translatePlanning(locale, "{0} fatura(s) detectada(s) · ver detalhes de importação", setup.invoices.length)
                            : translatePlanning(locale, "Detalhes e contadores da última leitura")}
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="size-4 shrink-0 text-[var(--text-muted)]" />
                  </button>

                  {/* Adicionar Nova Conexão */}
                  <button
                    type="button"
                    onClick={() => void handleOpenConnect()}
                    disabled={busy}
                    className="flex w-full items-center justify-between gap-3 p-4 text-left transition hover:bg-[var(--surface-2)] min-h-14"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--surface-2)] text-[var(--text)]">
                        <Plus className="size-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[var(--text)]">{translatePlanning(locale, "Adicionar nova conexão")}</p>
                        <p className="text-xs text-[var(--text-muted)] truncate">
                          {busy ? translatePlanning(locale, "Abrindo Pluggy Connect...") : translatePlanning(locale, "Conectar outro banco via Pluggy")}
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="size-4 shrink-0 text-[var(--text-muted)]" />
                  </button>

                  {/* Administração da Conexão */}
                  <button
                    type="button"
                    onClick={() => setActiveSheet("manage")}
                    className="flex w-full items-center justify-between gap-3 p-4 text-left transition hover:bg-[var(--surface-2)] min-h-14"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--surface-2)] text-[var(--text-muted)]">
                        <SlidersHorizontal className="size-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[var(--text)]">{translatePlanning(locale, "Gerenciar conexão")}</p>
                        <p className="text-xs text-[var(--text-muted)] truncate">
                          {translatePlanning(locale, "Limpar lançamentos importados, desvincular ou remover")} </p>
                      </div>
                    </div>
                    <ChevronRight className="size-4 shrink-0 text-[var(--text-muted)]" />
                  </button>
                </div>
              </section>
            </>
          ) : (
            /* Estado Vazio com credenciais configuradas: Nenhum banco conectado */
            <section className="space-y-5 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 md:p-8 text-center">
              <div className="mx-auto flex size-12 items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--surface-2)] text-[var(--text)]">
                <CreditCard className="size-6" />
              </div>

              <div className="space-y-1.5 max-w-md mx-auto">
                <h2 className="text-heading font-semibold text-[var(--text)]">{translatePlanning(locale, "Conectar ao Open Finance")}</h2>
                <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                  {translatePlanning(locale, "Suas credenciais estão configuradas. Conecte sua primeira conta ou cartão diretamente pelo Pluggy Connect.")} </p>
              </div>

              <div className="pt-2">
                <Button
                  type="button"
                  onClick={() => void handleOpenConnect()}
                  disabled={busy}
                  className="min-h-12 w-full sm:w-auto px-6 font-medium gap-2"
                >
                  <Plus className="size-4" />
                  {busy ? translatePlanning(locale, "Abrindo Pluggy Connect...") : translatePlanning(locale, "Conectar conta")}
                </Button>
              </div>

              {/* Caminho Passport / Meu Pluggy: vincular pelo itemId copiado do painel Pluggy */}
              <div className="mx-auto max-w-md space-y-2 border-t border-[var(--line)] pt-5 text-left">
                <label htmlFor="passport-item-id" className="block text-sm font-medium text-[var(--text)]">
                  {translatePlanning(locale, "Ou vincule pelo itemId do Passport / Meu Pluggy")}
                </label>
                <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                  {translatePlanning(locale, "Cole o itemId copiado no painel do Pluggy (passport.pluggy.ai ou Dashboard Demo). Ele vincula a conexão à sua conta sem abrir o widget.")}
                </p>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input
                    id="passport-item-id"
                    value={pastedItemId}
                    onChange={(e) => setPastedItemId(e.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                    className="min-h-11 flex-1 font-mono text-xs"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void handleLinkPastedItem()}
                    disabled={busy || !pastedItemId.trim()}
                    className="min-h-11 px-5"
                  >
                    {translatePlanning(locale, "Vincular itemId")}
                  </Button>
                </div>
              </div>
            </section>
          )}
        </>
      )}

      {/* ─────────────────────────────────────────────────────────────────── */}
      {/* SHEET 1: Trocar / Configurar Credenciais */}
      {/* ─────────────────────────────────────────────────────────────────── */}
      {activeSheet === "credentials" ? (
        <Sheet
          title={setup.credentialConfigured ? translatePlanning(locale, "Trocar credenciais Pluggy") : translatePlanning(locale, "Adicionar credenciais Pluggy")}
          maxWidth="xl"
          onClose={() => setActiveSheet(null)}
        >
          <div className="space-y-4">
            <PluggyCredentialsGuide key={userId} />

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await handleSaveCredentials(new FormData(e.currentTarget), e.currentTarget);
              }}
              className="space-y-4"
            >
              <p className="text-xs text-[var(--text-muted)]">
                {setup.credentialConfigured
                  ? translatePlanning(locale, "Informe o novo par de Client ID e Client Secret. As credenciais anteriores serão substituídas após a validação.")
                  : translatePlanning(locale, "Cole abaixo as credenciais obtidas no Dashboard da Pluggy para habilitar o Open Finance.")}
              </p>

              <Field
                label={setup.credentialConfigured ? translatePlanning(locale, "Novo Client ID") : "Client ID"}
                hint={translatePlanning(locale, "Identificador único da aplicação na Pluggy")}
              >
                <Input
                  name="clientId"
                  required
                  placeholder={translatePlanning(locale, "Ex.: 00000000-0000-0000-0000-000000000000")}
                  autoComplete="off"
                  disabled={busy}
                />
              </Field>

              <Field
                label={setup.credentialConfigured ? translatePlanning(locale, "Novo Client Secret") : "Client Secret"}
                hint={translatePlanning(locale, "Chave secreta da aplicação (criptografada no servidor)")}
              >
                <Input
                  name="clientSecret"
                  type="password"
                  required
                  placeholder={translatePlanning(locale, "Ex.: 00000000-0000-0000-0000-000000000000")}
                  autoComplete="off"
                  disabled={busy}
                />
              </Field>

              <div className="flex items-start gap-2 text-[0.6875rem] text-[var(--text-muted)]">
                <Lock className="size-3.5 shrink-0 mt-0.5 text-[var(--text-muted)]" />
                <span>
                  {translatePlanning(locale, "Criptografia AES-256-GCM. O Client Secret nunca é devolvido ao navegador nem exposto em logs.")} </span>
              </div>

              <div className="flex flex-col sm:flex-row gap-2 pt-2">
                <Button
                  type="submit"
                  disabled={busy}
                  className="min-h-11 w-full sm:w-auto font-medium"
                >
                  {busy ? translatePlanning(locale, "Validando e salvando...") : translatePlanning(locale, "Salvar e validar credenciais")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => setActiveSheet(null)}
                  className="min-h-11 w-full sm:w-auto"
                >
                  {translatePlanning(locale, "Cancelar")} </Button>
              </div>
            </form>
          </div>
        </Sheet>
      ) : null}

      {/* ─────────────────────────────────────────────────────────────────── */}
      {/* SHEET 2: Contas Vinculadas */}
      {/* ─────────────────────────────────────────────────────────────────── */}
      {activeSheet === "accounts" && activeConnection ? (
        <Sheet title={translatePlanning(locale, "Contas vinculadas")} onClose={() => setActiveSheet(null)}>
          <div className="space-y-4">
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between border-b border-[var(--line)] pb-3">
              <p className="text-xs text-[var(--text-muted)]">
                {translatePlanning(locale, "Associe as contas descobertas na Pluggy às suas contas locais cadastradas.")} </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void loadAccounts()}
                disabled={busy}
                className="min-h-11 gap-1.5 shrink-0 self-start sm:self-auto"
              >
                <RefreshCw className={`size-3.5 ${busy ? "animate-spin" : ""}`} />
                {translatePlanning(locale, "Atualizar contas Pluggy")} </Button>
            </div>

            {remote.some((account) => account.type === "CREDIT") &&
            !setup.accounts.some((account) => account.type === "CREDIT_CARD") ? (
              <div role="status" className="rounded-xl border border-[var(--line-strong)] bg-[var(--warn-soft)] p-3 text-xs text-[var(--text-muted)]">
                {translatePlanning(locale, "O item Pluggy tem cartão de crédito, mas ainda não há uma conta local de cartão. Em")}{" "}
                <Link className="font-medium text-[var(--text)] underline inline-flex min-h-11 items-center" href="/configuracoes">
                  {translatePlanning(locale, "Configurações → Contas e cartões → Nova conta")} </Link>
                {translatePlanning(locale, ", crie uma conta do tipo &ldquo;Cartão de crédito&rdquo; e volte para vinculá-la.")} </div>
            ) : null}

            {remote.length ? (
              <ul className="space-y-3">
                {setup.accounts.map((a) => (
                  <li
                    key={a.id}
                    className="grid gap-2.5 rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-3.5 sm:grid-cols-[minmax(0,1fr)_1fr_auto] sm:items-end"
                  >
                    <label htmlFor={`remote-${a.id}`} className="text-sm font-medium text-[var(--text)]">
                      {a.name}
                      <span className="block text-xs font-normal text-[var(--text-muted)] mt-0.5">
                        {a.type === "CREDIT_CARD" ? translatePlanning(locale, "Cartão de Crédito") : a.type === "INVESTMENT" ? translatePlanning(locale, "Investimentos") : translatePlanning(locale, "Conta Bancária")} {translatePlanning(locale, "· modo")}{" "}
                        <strong className={a.financeMode === "integracao" ? "text-[var(--text-in)] font-medium" : "text-[var(--text-muted)] font-normal"}>
                          {a.financeMode === "integracao" ? translatePlanning(locale, "automático (Pluggy)") : "manual"}
                        </strong>
                        {a.type === "CREDIT_CARD" && a.creditLimitCents !== null
                          ? translatePlanning(locale, " · limite {0} ({1})", formatCents(a.creditLimitCents ?? 0, locale), a.availableCreditCents === null ? translatePlanning(locale, "indisponível") : translatePlanning(locale, "{0} disponível", formatCents(a.availableCreditCents, locale)))
                          : ""}
                      </span>
                    </label>

                    <select
                      id={`remote-${a.id}`}
                      value={remoteSelection[a.id] ?? a.externalAccountId ?? ""}
                      onChange={(event) => setRemoteSelection((current) => ({ ...current, [a.id]: event.target.value }))}
                      className="min-h-12 w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 text-base! sm:text-sm text-[var(--text)]"
                    >
                      <option value="" disabled={!manualEntry}>{manualEntry ? translatePlanning(locale, "Sem vínculo (modo manual)") : translatePlanning(locale, "Selecione uma conta bancária")}</option>
                      {remote
                        .filter((r) => (r.type === "INVESTMENT") === (a.type === "INVESTMENT") && (r.type === "CREDIT") === (a.type === "CREDIT_CARD"))
                        .map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name} ({r.currency})
                          </option>
                        ))}
                    </select>

                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={async () => {
                        const externalAccountId = (remoteSelection[a.id] ?? a.externalAccountId ?? "") || null;
                        setBusy(true);
                        const result = await linkOpenFinanceAccount({
                          accountId: a.id,
                          connectionId: activeConnection.id,
                          externalAccountId,
                          mode: externalAccountId ? "integracao" : "manual",
                        });
                        setBusy(false);
                        setMessage(result.error ?? translatePlanning(locale, "Vínculo salvo com sucesso; histórico preservado."));
                        router.refresh();
                      }}
                      className="min-h-11 shrink-0"
                    >
                      {translatePlanning(locale, "Salvar vínculo")} </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="rounded-xl border border-dashed border-[var(--line-strong)] p-6 text-center space-y-1">
                <p className="text-xs font-medium text-[var(--text)]">{translatePlanning(locale, "Contas ainda não carregadas")}</p>
                <p className="text-xs text-[var(--text-muted)]">
                  {translatePlanning(locale, "Clique no botão &ldquo;Atualizar contas Pluggy&rdquo; acima para listar as contas disponíveis nesta conexão.")} </p>
              </div>
            )}
          </div>
        </Sheet>
      ) : null}

      {/* ─────────────────────────────────────────────────────────────────── */}
      {/* SHEET 3: Histórico e Faturas */}
      {/* ─────────────────────────────────────────────────────────────────── */}
      {activeSheet === "sync_details" && activeConnection ? (
        <Sheet title={translatePlanning(locale, "Histórico e faturas")} onClose={() => setActiveSheet(null)}>
          <div className="space-y-5">
            <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-4 text-xs text-[var(--text-muted)]">
              {translatePlanning(locale, "As atualizações acontecem automaticamente sempre que a Pluggy envia novos eventos via webhook.")}
            </div>

            {/* Faturas Pluggy */}
            <div className="space-y-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {translatePlanning(locale, "Faturas Pluggy (")}{setup.invoices.length})
              </h3>
              {setup.invoices.length ? (
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {setup.invoices.map((invoice) => (
                    <div
                      key={`${invoice.accountId}-${invoice.invoiceRef}-${invoice.dueDate.toISOString()}`}
                      className="rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-3.5 text-xs space-y-1.5"
                    >
                      <p className="font-semibold text-[var(--text)]">
                        {setup.accounts.find((a) => a.id === invoice.accountId)?.name ?? translatePlanning(locale, "Cartão")}
                      </p>
                      <p className="text-[var(--text-muted)]">
                        {translatePlanning(locale, "Vencimento:")} {invoice.dueDate.toLocaleDateString(locale === "en" ? "en-US" : "pt-BR")}
                      </p>
                      <div className="flex items-center justify-between pt-1 font-medium text-[var(--text)] border-t border-[var(--line)]">
                        <span>{translatePlanning(locale, "Total:")} {invoice.totalAmountCents === null ? translatePlanning(locale, "indisponível") : formatCents(invoice.totalAmountCents, locale)}</span>
                        {invoice.minimumPaymentCents !== null ? (
                          <span className="text-[var(--text-muted)] font-normal text-[0.6875rem]">
                            {translatePlanning(locale, "Mín:")} {formatCents(invoice.minimumPaymentCents, locale)}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-[var(--text-muted)]">{translatePlanning(locale, "Nenhuma fatura de cartão de crédito registrada no momento.")}</p>
              )}
            </div>
          </div>
        </Sheet>
      ) : null}

      {/* ─────────────────────────────────────────────────────────────────── */}
      {/* SHEET 4: Gerenciar Conexão */}
      {/* ─────────────────────────────────────────────────────────────────── */}
      {activeSheet === "manage" && activeConnection ? (
        <Sheet title={translatePlanning(locale, "Gerenciar conexão")} onClose={() => setActiveSheet(null)}>
          <div className="space-y-4">
            <p className="text-xs text-[var(--text-muted)]">
              {translatePlanning(locale, "Opções de manutenção e desvinculação da conexão &ldquo;")}{activeConnection.label || "ativa"}{translatePlanning(locale, "&rdquo;.")} </p>

            <div className="space-y-3">
              {/* Opção 1: Limpar dados */}
              <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-4 space-y-2.5">
                <div>
                  <p className="text-sm font-medium text-[var(--text)]">{translatePlanning(locale, "Limpar lançamentos importados")}</p>
                  <p className="text-xs text-[var(--text-muted)]">
                    {translatePlanning(locale, "Exclui transações e faturas trazidas por esta conexão, mantendo a conexão ativa para futuras leituras.")} </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void deleteAll(activeConnection)}
                  className="min-h-11 w-full sm:w-auto text-[var(--text-out)] hover:bg-[var(--out-soft)] hover:text-[var(--text-out)]"
                >
                  {translatePlanning(locale, "Excluir dados importados")} </Button>
              </div>

              {/* Opção 2: Desconectar mantendo histórico */}
              <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-4 space-y-2.5">
                <div>
                  <p className="text-sm font-medium text-[var(--text)]">{translatePlanning(locale, "Desconectar e manter histórico")}</p>
                  <p className="text-xs text-[var(--text-muted)]">
                    {translatePlanning(locale, "Desvincula esta conexão, mas preserva todos os lançamentos já importados no seu histórico contábil.")} </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void removeConnection(activeConnection, false)}
                  className="min-h-11 w-full sm:w-auto"
                >
                  {translatePlanning(locale, "Desconectar (manter histórico)")} </Button>
              </div>

              {/* Opção 3: Desconectar e apagar tudo */}
              <div className="rounded-xl border border-[var(--line-strong)] bg-[var(--surface-2)] p-4 space-y-2.5">
                <div>
                  <p className="text-sm font-medium text-[var(--text-out)]">{translatePlanning(locale, "Desconectar e apagar lançamentos")}</p>
                  <p className="text-xs text-[var(--text-muted)]">
                    {translatePlanning(locale, "Desvincula a conexão e remove todas as transações e faturas originadas por ela.")} </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void removeConnection(activeConnection, true)}
                  className="min-h-11 w-full sm:w-auto text-[var(--text-out)] hover:bg-[var(--out-soft)] hover:text-[var(--text-out)]"
                >
                  {translatePlanning(locale, "Desconectar e apagar lançamentos")} </Button>
              </div>
            </div>

            {/* Credenciais Gerais */}
            <div className="pt-3 border-t border-[var(--line)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-[var(--text)]">{translatePlanning(locale, "Credenciais gerais Pluggy")}</p>
                <p className="text-xs text-[var(--text-muted)]">
                  {setup.connections.length > 0
                    ? translatePlanning(locale, "Remova todas as conexões ativas antes de apagar as credenciais salvas.")
                    : translatePlanning(locale, "ID salvo: {0}", setup.clientIdMasked ?? "configurado")}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy || setup.connections.length > 0 || !setup.credentialConfigured}
                onClick={() => void removeCredentials()}
                className="min-h-11 shrink-0"
              >
                {translatePlanning(locale, "Remover credenciais")} </Button>
            </div>
          </div>
        </Sheet>
      ) : null}
    </div>
  );
}
