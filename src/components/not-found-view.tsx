import Link from "next/link";
import { ArrowRight, Compass } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { NotFoundBackButton } from "@/components/not-found-back-button";
import type { Locale } from "@/lib/i18n/config";
import { getTranslator } from "@/lib/i18n/dictionaries";

export type NotFoundVariant = "global" | "app";

export function NotFoundView({
  variant = "global",
  locale = "pt-BR",
}: {
  variant?: NotFoundVariant;
  locale?: Locale;
}) {
  const t = getTranslator(locale);
  const headingId = "not-found-title";

  const shortcuts =
    variant === "global"
      ? [
          { href: "/lancamentos", label: t("Lançamentos") },
          { href: "/contas", label: t("Contas") },
          { href: "/login", label: t("Entrar") },
        ]
      : [
          { href: "/lancamentos", label: t("Lançamentos") },
          { href: "/contas-a-pagar", label: t("Contas a pagar") },
        ];

  const card = (
    <section
      aria-labelledby={headingId}
      className="card t-panel-reveal w-full max-w-xl min-w-0 p-6 sm:p-8"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 space-y-2">
          <p className="tnum text-xs font-medium tracking-[0.08em] text-[var(--text-subtle)] uppercase">
            {t("Erro 404")}
          </p>
          <p className="tnum text-5xl font-medium tracking-tight text-[var(--text)] sm:text-6xl">
            404
          </p>
        </div>

        <div
          aria-hidden="true"
          className="flex size-12 shrink-0 items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--surface-2)] text-[var(--acento)]"
        >
          <Compass className="size-6" strokeWidth={1.75} />
        </div>
      </div>

      <div className="mt-6 space-y-2">
        <h1
          id={headingId}
          className="text-2xl font-semibold tracking-tight text-balance text-[var(--text)] sm:text-[1.75rem]"
        >
          {t("Página não encontrada")}
        </h1>
        <p className="text-sm leading-relaxed text-pretty text-[var(--text-muted)] sm:text-base">
          {t("O endereço pode ter mudado, sido removido ou digitado com algum erro.")}
        </p>
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <Link
          href="/painel"
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[var(--acento)] px-5 py-2.5 text-sm font-medium text-[var(--on-acento)] transition-opacity hover:opacity-90"
        >
          <span>{t("Ir para o painel")}</span>
          <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
        </Link>

        {variant === "global" ? (
          <Link
            href="/"
            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-[var(--line-strong)] bg-[var(--surface-2)] px-4 py-2.5 text-sm font-medium text-[var(--text)] transition-colors hover:bg-[var(--surface-3)]"
          >
            {t("Voltar ao início")}
          </Link>
        ) : null}

        <NotFoundBackButton
          label={t("Voltar à página anterior")}
          fallbackHref={variant === "global" ? "/" : "/painel"}
        />
      </div>

      <nav
        aria-label={t("Atalhos úteis")}
        className="mt-7 border-t border-[var(--line)] pt-5"
      >
        <p className="mb-3 text-xs font-medium tracking-[0.04em] text-[var(--text-subtle)] uppercase">
          {t("Atalhos úteis")}
        </p>
        <ul className="flex flex-wrap gap-2">
          {shortcuts.map(({ href, label }) => (
            <li key={href} className="min-w-0">
              <Link
                href={href}
                className="t-card-hover inline-flex min-h-11 items-center rounded-xl border border-[var(--line)] bg-[var(--surface-2)] px-3.5 py-2 text-sm font-medium text-[var(--text)] hover:bg-[var(--surface-3)]"
              >
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </section>
  );

  if (variant === "app") {
    return <div className="flex w-full justify-center py-4 sm:py-8">{card}</div>;
  }

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--bg)]">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-4 sm:px-6 sm:py-6">
        <Link
          href="/"
          aria-label={t("Mutano Contas — voltar ao início")}
          className="inline-flex min-h-11 items-center"
        >
          <Logo />
        </Link>
      </header>
      <main className="mx-auto flex w-full max-w-6xl flex-1 items-center justify-center px-4 pb-12 sm:px-6">
        {card}
      </main>
    </div>
  );
}
