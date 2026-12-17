import { LanguageToggle } from "@/components/language-toggle";
import { getLocale } from "@/lib/i18n/server";
import { getTranslator } from "@/lib/i18n/dictionaries";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowRight,
  ChartPie,
  FileUp,
  Landmark,
  LifeBuoy,
  BookOpen,
  MessageCircle,
  Smartphone,
  Target,
  TrendingUp,
} from "lucide-react";
import { auth } from "@/lib/auth";
import { ThemeToggle } from "@/components/theme-toggle";
import { Logo } from "@/components/brand/logo";
import { InteractiveDemo } from "@/components/landing/interactive-demo";

export default async function LandingPage() {
  const t = getTranslator(await getLocale());
const features = [
  {
    icon: ChartPie,
    title: t("Fixo x variável, na hora"),
    text: t("Todo gasto entra classificado. Você vê na hora o que é compromisso do mês e o que dá para cortar."),
  },
  {
    icon: LifeBuoy,
    title: t("Reserva de emergência guiada"),
    text: t("O sistema calcula quanto você precisa guardar com base no seu custo de vida real — não em um número genérico."),
  },
  {
    icon: Target,
    title: t("Metas que se acompanham sozinhas"),
    text: t("Defina o objetivo e o prazo. A cada aporte, você vê o quanto falta e se o ritmo está dando conta."),
  },
  {
    icon: FileUp,
    title: t("Lançamentos e fatura importados"),
    text: t("Suba o CSV ou OFX do banco e do cartão. As categorias vêm sugeridas e duplicatas são bloqueadas."),
  },
  {
    icon: TrendingUp,
    title: t("Projeções com cenários"),
    text: t("Veja onde seu patrimônio chega em 1, 5 ou 10 anos mudando o quanto você guarda por mês."),
  },
  {
    icon: BookOpen,
    title: t("Didático de propósito"),
    text: t("Cada número vem com a explicação do porquê ele importa. Controle financeiro sem jargão."),
  },
];



  const session = await auth();
  if ((session?.user as { id?: string } | undefined)?.id) redirect("/painel");

  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6 sm:py-6">
        <Link href="/" aria-label="Mutano Contas" className="inline-flex min-h-11 items-center"><Logo /></Link>
        <div className="flex max-w-full flex-wrap items-center gap-2">
          <LanguageToggle />
          <ThemeToggle />
          <Link
            href="/login"
            className="inline-flex min-h-11 items-center rounded-xl px-4 py-2 text-sm font-medium transition-colors hover:bg-[var(--surface-2)]"
          >
            {t("Entrar")}</Link>
          <Link
            href="/cadastro"
            className="inline-flex min-h-11 items-center rounded-xl bg-brand-600 px-4 py-2 text-sm font-medium text-[var(--on-acento)] shadow-sm transition-colors hover:bg-brand-700"
          >
            {t("Criar conta")}</Link>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
        <section className="pt-14 pb-16 text-center sm:pt-20">
          <h1 className="mx-auto max-w-3xl text-4xl leading-[1.1] font-semibold tracking-tight text-balance sm:text-5xl">
            {t("Clareza no que entra, no que sai e no que sobra")}</h1>
          <p className="muted mx-auto mt-5 max-w-xl text-base leading-relaxed text-pretty">
            {t("Um controle financeiro que não te deixa sozinho com uma planilha. Ele separa gasto fixo de variável, calcula sua reserva, acompanha metas e mostra onde você chega se mantiver o ritmo.")}</p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/cadastro"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand-600 px-6 text-sm font-medium text-[var(--on-acento)] shadow-sm transition-colors hover:bg-brand-700"
            >
              {t("Começar agora")}<ArrowRight className="size-4" />
            </Link>
            <a
              href="#demo"
              className="inline-flex min-h-11 items-center rounded-xl border border-[var(--line)] bg-[var(--surface)] px-6 text-sm font-medium transition-colors hover:bg-[var(--surface-2)]"
            >
              {t("Testar demo interativa")}
            </a>
          </div>
          <ul className="mt-6 flex flex-wrap items-center justify-center gap-2">
            {[
              { icon: Landmark, label: t("Open Finance automático") },
              { icon: Smartphone, label: t("Apple Pay na hora") },
              { icon: MessageCircle, label: t("Chat no Telegram") },
            ].map(({ icon: Icon, label }) => (
              <li
                key={label}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--surface)] px-3 py-1 text-xs font-medium text-[var(--text-muted)]"
              >
                <Icon aria-hidden="true" className="size-3.5 text-[var(--acento)]" strokeWidth={1.75} />
                {label}
              </li>
            ))}
          </ul>
        </section>

        <section id="demo" aria-label={t("Testar demo interativa")} className="scroll-mt-6 pb-14">
          <InteractiveDemo />
        </section>

        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {features.map(({ icon: Icon, title, text }) => (
            <div key={title} className="min-w-0 border-t border-[var(--line)] py-6">
              <div className="mb-3 text-[var(--text-muted)]">
                <Icon aria-hidden="true" className="size-5" strokeWidth={1.5} />
              </div>
              <h2 className="text-heading font-medium">{title}</h2>
              <p className="muted mt-1.5 text-[0.875rem] leading-relaxed">{text}</p>
            </div>
          ))}
        </section>

        <section className="mt-12 flex flex-col items-start gap-4 border-t border-[var(--line)] py-8 text-left">
          <h2 className="max-w-lg text-2xl font-semibold tracking-tight text-balance">
            {t("Está endividado? O primeiro passo é enxergar o tamanho real do buraco.")}</h2>
          <p className="muted max-w-lg text-[0.9375rem] leading-relaxed">
            {t("Cadastre suas dívidas como metas de quitação, veja quanto de juros você paga por mês e descubra quanto precisa direcionar para sair no prazo que der para você.")}</p>
          <Link
            href="/cadastro"
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand-600 px-6 text-sm font-medium text-[var(--on-acento)] transition-colors hover:bg-brand-700"
          >
            {t("Criar minha conta")}<ArrowRight className="size-4" />
          </Link>
        </section>
      </main>

      <footer className="border-t">
        <div className="muted mx-auto max-w-6xl px-4 py-6 sm:px-6 text-xs">
          {t("Mutano Contas — seus dados ficam na sua conta. Este sistema é uma ferramenta de organização e não substitui orientação profissional de investimentos.")}</div>
      </footer>
    </div>
  );
}
