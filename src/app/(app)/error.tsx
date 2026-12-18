"use client";

import { useTranslation } from "@/lib/i18n/use-translation";


import { Button } from "@/components/ui/button";

export function formatSafeErrorReference(
  error: Error & { digest?: string }
): string | null {
  if (typeof error?.digest === "string" && error.digest.trim().length > 0) {
    const clean = error.digest.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32);
    if (clean.length > 0) {
      return `digest:${clean}`;
    }
  }

  const safeName =
    (error?.name || "Error").replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 32) ||
    "Error";

  if (typeof error?.message !== "string" || error.message.trim().length === 0) {
    return safeName;
  }

  if (
    /postgres|select\s|insert\s|update\s|delete\s|bearer\s|token|secret|api[_-]?key|password/i.test(
      error.message
    )
  ) {
    return safeName;
  }

  const safeMsg = error.message
    .replace(/https?:\/\/\S+/g, "[url]")
    .replace(/\S+@\S+/g, "[email]")
    .replace(
      /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,3}\)?[\s.-]?)?\d{3,5}[\s.-]\d{2,4}(?:[\s.-]\d{2,4})*/g,
      "[num]"
    )
    .replace(/\d{4,}/g, "[num]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100);

  return safeMsg.length > 0 ? `${safeName}: ${safeMsg}` : safeName;
}

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslation();
  const refCode = formatSafeErrorReference(error);

  return <section role="alert" className="card min-w-0 space-y-4 p-6">
    <h1 className="text-display">{t("Não foi possível carregar os dados")}</h1>
    <p className="text-sm text-[var(--text-muted)]">{t("Tente novamente para recuperar esta tela.")}</p>
    <Button className="min-h-11" onClick={() => reset()}>{t("Tentar novamente")}</Button>
    {refCode ? (
      <p className="font-mono text-xs text-[var(--text-muted)] break-all">
        {t("Código do erro:")} {refCode}
      </p>
    ) : null}
  </section>;
}
