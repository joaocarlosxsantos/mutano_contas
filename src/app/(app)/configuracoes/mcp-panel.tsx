"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Check, Copy, Eye, EyeOff, KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { useLocale } from "@/lib/i18n/context";
import { translatePlanning } from "@/lib/i18n/dictionaries/planning";
import {
  buildMcpClientConfigJson,
  buildMcpEndpointUrl,
  buildMcpTokenPayload,
  MCP_EXPIRY_OPTIONS,
  parseMcpTokenResponse,
  type McpTokenExpiry,
} from "./mcp-config";

type CopiedTarget = "url" | "token" | "json" | null;

const emptySubscribe = () => () => {};

export function McpPanel() {
  const locale = useLocale();
  const origin = useSyncExternalStore(
    emptySubscribe,
    () => window.location.origin,
    () => null,
  );
  const [expiry, setExpiry] = useState<McpTokenExpiry>("90");
  const [pending, setPending] = useState(false);
  const [revoked, setRevoked] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [showToken, setShowToken] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<CopiedTarget>(null);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(null), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const endpointUrl = useMemo(() => buildMcpEndpointUrl(origin), [origin]);
  const configJson = useMemo(() => buildMcpClientConfigJson(endpointUrl, token), [endpointUrl, token]);

  async function copyText(target: Exclude<CopiedTarget, null>, value: string) {
    try {
      if (!navigator.clipboard?.writeText) {
        setError(translatePlanning(locale, "Não foi possível copiar automaticamente."));
        return;
      }
      await navigator.clipboard.writeText(value);
      setCopied(target);
      setError(null);
    } catch {
      setError(translatePlanning(locale, "Não foi possível copiar automaticamente."));
    }
  }

  async function handleGenerateToken() {
    setPending(true);
    setError(null);
    try {
      const response = await fetch("/api/external/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildMcpTokenPayload(expiry)),
      });
      const data: unknown = await response.json().catch(() => null);
      const parsed = parseMcpTokenResponse(response.ok, data);
      if (!parsed.ok) {
        setError(translatePlanning(locale, parsed.errorKey));
        return;
      }
      setToken(parsed.token);
      setRevoked(false);
      setExpiresAt(parsed.expiresAt);
      setShowToken(false);
    } catch {
      setError(translatePlanning(locale, "Não foi possível gerar o token MCP. Tente novamente."));
    } finally {
      setPending(false);
    }
  }

  async function handleRevokeTokens() {
    setPending(true);
    setError(null);
    try {
      const response = await fetch("/api/external/token", { method: "DELETE" });
      if (!response.ok) {
        setError(translatePlanning(locale, "Não foi possível revogar os tokens. Tente novamente."));
        return;
      }
      setToken(null);
      setExpiresAt(null);
      setShowToken(false);
      setRevoked(true);
    } catch {
      setError(translatePlanning(locale, "Não foi possível revogar os tokens. Tente novamente."));
    } finally {
      setPending(false);
    }
  }

  const formattedExpiry = useMemo(() => {
    if (!expiresAt) return null;
    const parsedDate = new Date(expiresAt);
    if (Number.isNaN(parsedDate.getTime())) return null;
    return new Intl.DateTimeFormat(locale === "en" ? "en-US" : "pt-BR", {
      dateStyle: "medium",
    }).format(parsedDate);
  }, [expiresAt, locale]);

  return (
    <div className="space-y-4 p-4 pt-0">
      <p className="text-sm text-[var(--text-muted)]">
        {translatePlanning(locale, "Use o endpoint Streamable HTTP abaixo e um token Bearer para consultar suas finanças em clientes MCP compatíveis.")}
      </p>

      <Field label={translatePlanning(locale, "Endpoint MCP (Streamable HTTP)")}>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Input
            readOnly
            value={endpointUrl}
            aria-label={translatePlanning(locale, "Endpoint MCP (Streamable HTTP)")}
            className="min-h-11 font-mono text-xs sm:text-sm"
          />
          <Button
            type="button"
            variant="outline"
            onClick={() => copyText("url", endpointUrl)}
            className="min-h-11 shrink-0"
          >
            {copied === "url" ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
            {copied === "url" ? translatePlanning(locale, "Copiado") : translatePlanning(locale, "Copiar link")}
          </Button>
        </div>
      </Field>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <Field label={translatePlanning(locale, "Validade do token")} className="flex-1">
          <Select
            value={expiry}
            onChange={(event) => setExpiry(event.target.value as McpTokenExpiry)}
            disabled={pending}
            className="min-h-11"
          >
            {MCP_EXPIRY_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {translatePlanning(locale, option.labelKey)}
              </option>
            ))}
          </Select>
        </Field>
        <Button
          type="button"
          disabled={pending}
          onClick={handleGenerateToken}
          className="min-h-11 shrink-0 bg-[var(--acento)] text-[var(--on-acento)]"
        >
          <KeyRound className="size-4" aria-hidden="true" />
          {pending ? translatePlanning(locale, "Gerando...") : translatePlanning(locale, "Gerar token")}
        </Button>
      </div>

      <div aria-live="polite" className="space-y-3">
        {revoked ? <p role="status" className="text-sm text-[var(--text)]">{translatePlanning(locale, "Tokens externos revogados. Todos os tokens anteriores foram invalidados.")}</p> : null}
        {error ? (
          <p role="alert" className="text-sm text-[var(--text-out)]">
            {error}
          </p>
        ) : null}

        {token ? (
          <div className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-[var(--text)]">
                {translatePlanning(locale, "Token Bearer gerado")}
              </span>
              <span className="text-xs text-[var(--text-muted)]">
                {formattedExpiry
                  ? translatePlanning(locale, "Expira em {0}", formattedExpiry)
                  : translatePlanning(locale, "Sem expiração")}
              </span>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <Input
                readOnly
                type={showToken ? "text" : "password"}
                value={token}
                aria-label={translatePlanning(locale, "Token Bearer gerado")}
                className="min-h-11 font-mono text-xs sm:text-sm"
              />
              <div className="flex shrink-0 gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowToken((prev) => !prev)}
                  aria-label={showToken ? translatePlanning(locale, "Ocultar token") : translatePlanning(locale, "Mostrar token")}
                  className="min-h-11"
                >
                  {showToken ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => copyText("token", token)}
                  className="min-h-11"
                >
                  {copied === "token" ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
                  {copied === "token" ? translatePlanning(locale, "Copiado") : translatePlanning(locale, "Copiar token")}
                </Button>
              </div>
            </div>

            <p className="text-xs text-[var(--text-muted)]">
              {translatePlanning(locale, "Este token é exibido apenas uma vez. Guarde-o em local seguro e não compartilhe.")}
            </p>
          </div>
        ) : null}
      </div>

      <Button type="button" variant="outline" disabled={pending} onClick={handleRevokeTokens} className="min-h-11">
        {pending ? translatePlanning(locale, "Revogando...") : translatePlanning(locale, "Revogar tokens")}
      </Button>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-[var(--text-muted)]">
            {translatePlanning(locale, "Configuração JSON (mcpServers)")}
          </span>
          <Button
            type="button"
            variant="outline"
            onClick={() => copyText("json", configJson)}
            className="min-h-11"
          >
            {copied === "json" ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
            {copied === "json" ? translatePlanning(locale, "Copiado") : translatePlanning(locale, "Copiar JSON")}
          </Button>
        </div>
        <pre className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3 font-mono text-xs leading-relaxed text-[var(--text)]">
          <code>{configJson}</code>
        </pre>
      </div>
    </div>
  );
}
