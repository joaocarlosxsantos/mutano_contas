import type { Locale } from "@/lib/i18n/config";
import { translatePlanning } from "@/lib/i18n/dictionaries/planning";
import { getLocale } from "@/lib/i18n/server";
import { LanguageToggle } from "@/components/language-toggle";
import { ThemeToggle } from "@/components/theme-toggle";
import { canUseCapability } from "@/lib/usage-profile";
import { MobileDisclosure } from "@/components/ui/mobile-disclosure";
import { requireUserId } from "@/lib/auth";
import { getAccountsWithStats, getCategories, getUser, isTelegramLinked } from "@/server/queries";
import { getCategoryRulesForUser } from "@/server/categorization/rules-queries";
import { getOpenFinanceSetup } from "@/server/actions/open-finance";
import { getRecentExternalIngestEvents } from "@/server/external-api/ingest-events";
import { PageHeader } from "@/components/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { ProfileForm } from "./profile-form";
import { AccountsPanel } from "./accounts-panel";
import { CategoriesPanel } from "./categories-panel";
import { LearnedRulesPanel } from "./learned-rules-panel";
import { TelegramPanel } from "./telegram-panel";
import { McpPanel } from "./mcp-panel";
import { ApplePayPanel } from "./apple-pay-panel";
import { BackupButton } from "./backup-button";
import { FeedbackPanel } from "@/components/feedback/feedback-panel";
import { IntegrationPanel } from "./integracao/panel";
import { ConnectionsOverview } from "./connections-overview";
import { connectionStatuses } from "./connections-status";
import { resolveSettingsSection } from "./settings-sections-model";
import { SettingsSections, type SettingsSectionItem } from "./settings-sections";
import Link from "next/link";
import { Bell, ArrowRight } from "lucide-react";
import { OnboardingSettingsActions } from "@/components/onboarding/settings-actions";

function localizedmetadata(locale: Locale) { return { title: translatePlanning(locale, "Configurações") }; }
export async function generateMetadata() { return localizedmetadata(await getLocale()); }

export default async function SettingsPage({
  searchParams,
}: {
  searchParams?: Promise<{ secao?: string }>;
}) {
  const locale = await getLocale().catch(() => "pt-BR" as const);
  const userId = await requireUserId();
  const resolvedSearchParams = searchParams ? await searchParams : undefined;
  const initialSection = resolveSettingsSection(resolvedSearchParams?.secao);

  let geralContent: SettingsSectionItem["content"] = null;
  let conexoesContent: SettingsSectionItem["content"] = null;
  let contasContent: SettingsSectionItem["content"] = null;
  let dadosContent: SettingsSectionItem["content"] = null;

  if (initialSection === "geral") {
    const user = await getUser(userId);
    geralContent = (
      <div className="space-y-4">
        <OnboardingSettingsActions />

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card className="min-w-0">
            <CardHeader
              title={translatePlanning(locale, "Idioma e tema")}
              subtitle={translatePlanning(locale, "Escolha o idioma e a aparência do aplicativo.")}
            />
            <div className="divide-y divide-[var(--line)]">
              <div className="flex items-center justify-between gap-3 py-2.5 first:pt-0">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--text)]">{translatePlanning(locale, "Idioma")}</p>
                  <p className="text-xs leading-snug text-[var(--text-muted)]">{translatePlanning(locale, "Escolha o idioma do aplicativo.")}</p>
                </div>
                <LanguageToggle />
              </div>
              <div className="flex items-center justify-between gap-3 py-2.5 last:pb-0">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--text)]">{translatePlanning(locale, "Tema")}</p>
                  <p className="text-xs leading-snug text-[var(--text-muted)]">{translatePlanning(locale, "Alterne entre claro e escuro.")}</p>
                </div>
                <ThemeToggle />
              </div>
            </div>
          </Card>

          <Card className="min-w-0">
            <CardHeader
              title={translatePlanning(locale, "Perfil financeiro")}
              subtitle={translatePlanning(locale, "Renda e objetivos de economia.")}
            />
            <MobileDisclosure label={translatePlanning(locale, "Editar perfil financeiro")}>
              <ProfileForm
                defaults={{
                  name: user.name,
                  income: user.monthlyIncomeCents,
                  emergencyMonths: user.emergencyMonths,
                  savingsTargetPct: user.savingsTargetPct,
                }}
              />
            </MobileDisclosure>
          </Card>
        </div>
      </div>
    );
  } else if (initialSection === "conexoes") {
    const [telegramLinked, user, maybeOpenFinanceSetup, ingestHistory] = await Promise.all([
      isTelegramLinked(userId),
      getUser(userId),
      getOpenFinanceSetup().catch(() => null),
      getRecentExternalIngestEvents(userId, 15),
    ]);
    const canIntegrate = canUseCapability(user.usageProfile, "integration");
    const openFinanceSetup = canIntegrate ? maybeOpenFinanceSetup : null;
    const connections = connectionStatuses({
      canIntegrate,
      credentialConfigured: openFinanceSetup?.credentialConfigured ?? false,
      connections: openFinanceSetup?.connections ?? [],
      telegramLinked,
    });
    conexoesContent = (
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="min-w-0 lg:col-span-2">
          <ConnectionsOverview items={connections} locale={locale} />
        </div>

        {openFinanceSetup && (
          <Card id="open-finance" className="min-w-0 scroll-mt-20 lg:col-span-2">
            <CardHeader
              title="Open Finance"
              subtitle={translatePlanning(locale, "Conecte o Pluggy e escolha a fonte de cada conta.")}
            />
            <IntegrationPanel initial={openFinanceSetup} userId={userId} />
          </Card>
        )}

        <Card id="telegram" className="min-w-0 scroll-mt-20">
          <CardHeader title="Telegram" subtitle={translatePlanning(locale, "Vincule seu chat privado ao Mutano Contas.")} />
          <TelegramPanel />
        </Card>

        <Card id="mcp" className="min-w-0 scroll-mt-20">
          <CardHeader
            title={translatePlanning(locale, "MCP (Consulta externa)")}
            subtitle={translatePlanning(locale, "Conecte assistentes externos via Streamable HTTP e token Bearer.")}
          />
          <McpPanel />
        </Card>

        <Card id="apple-pay" className="min-w-0 scroll-mt-20 lg:col-span-2">
          <CardHeader
            title={translatePlanning(locale, "Apple Pay (Atalho do iPhone)")}
            subtitle={translatePlanning(locale, "Registre compras do Apple Pay automaticamente sem duplicar com o Open Finance.")}
          />
          <ApplePayPanel
            recentEvents={ingestHistory.events}
            historyLoadError={ingestHistory.loadError}
          />
        </Card>
      </div>
    );
  } else if (initialSection === "contas") {
    const [accounts, categories, rulesPage] = await Promise.all([
      getAccountsWithStats(userId),
      getCategories(userId),
      getCategoryRulesForUser(userId, { limit: 100 }).catch(() => ({ rules: [], total: 0 })),
    ]);
    contasContent = (
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="min-w-0 lg:col-span-2">
          <CardHeader
            title={translatePlanning(locale, "Contas e cartões")}
            subtitle={translatePlanning(locale, "Gerencie suas contas financeiras.")}
          />
          <AccountsPanel
            accounts={accounts.map((a) => ({
              id: a.id,
              name: a.name,
              type: a.type,
              color: a.color,
              institution: a.institution,
              archived: a.archived,
              transactionCount: a.transactionCount,
              recurringCount: a.recurringCount,
              closingDay: a.closingDay,
              dueDay: a.dueDay,
              financeMode: a.financeMode,
            }))}
          />
        </Card>

        <Card className="min-w-0 lg:col-span-2">
          <CardHeader
            title={translatePlanning(locale, "Categorias")}
            subtitle={translatePlanning(locale, "As palavras-chave são o que faz a importação adivinhar a categoria certa. Separe por vírgula.")}
          />
          <CategoriesPanel
            categories={categories.map((c) => ({
              id: c.id,
              name: c.name,
              kind: c.kind as "INCOME" | "EXPENSE",
              nature: c.nature as "FIXED" | "VARIABLE",
              color: c.color,
              keywords: c.keywords,
            }))}
          />
        </Card>

        <Card className="min-w-0 lg:col-span-2">
          <CardHeader
            title={translatePlanning(locale, "Regras aprendidas")}
            subtitle={translatePlanning(locale, "Regras criadas ao categorizar um lançamento. Elas definem a categoria dos próximos lançamentos parecidos.")}
          />
          <LearnedRulesPanel
            initialRules={rulesPage.rules.map((r) => ({
              id: r.id,
              normalizedPattern: r.normalizedPattern,
              categoryId: r.categoryId,
              categoryName: r.categoryName,
              categoryKind: r.categoryKind,
              source: r.source,
              matchCount: r.matchCount,
            }))}
            totalRules={rulesPage.total}
            categories={categories.map((c) => ({
              id: c.id,
              name: c.name,
              kind: c.kind as "INCOME" | "EXPENSE",
            }))}
          />
        </Card>
      </div>
    );
  } else {
    dadosContent = (
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="min-w-0 border-[var(--acento)]/30">
          <CardHeader
            title={translatePlanning(locale, "Notificações")}
            subtitle={translatePlanning(locale, "Caixa de avisos no app, Web Push nativo (PWA) e preferências por canal.")}
          />
          <Link
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--acento)] px-4 py-2 text-sm font-semibold text-[var(--on-acento)] transition hover:opacity-90"
            href="/notificacoes"
          >
            <Bell className="size-4" />
            {translatePlanning(locale, "Abrir notificações")} <ArrowRight className="size-4" />
          </Link>
        </Card>

        <Card className="min-w-0">
          <CardHeader
            title={translatePlanning(locale, "Backup / Exportação")}
            subtitle={translatePlanning(locale, "Exporte um backup completo do seu perfil financeiro em JSON.")}
          />
          <BackupButton />
        </Card>

        <Card id="feedback" tabIndex={-1} className="min-w-0 scroll-mt-6 focus:outline-none lg:col-span-2">
          <CardHeader
            title={locale === "en" ? "Feedback & Suggestions" : "Feedback e sugestões"}
            subtitle={
              locale === "en"
                ? "Send bug reports or improvement suggestions to the app team."
                : "Envie relatos de bugs ou sugestões de melhoria para a equipe do aplicativo."
            }
          />
          <FeedbackPanel />
        </Card>
      </div>
    );
  }

  const sections: SettingsSectionItem[] = [
    { id: "geral", label: translatePlanning(locale, "Geral"), content: geralContent },
    { id: "conexoes", label: translatePlanning(locale, "Conexões"), content: conexoesContent },
    { id: "contas", label: translatePlanning(locale, "Contas & Categorias"), content: contasContent },
    { id: "dados", label: translatePlanning(locale, "Notificações & Dados"), content: dadosContent },
  ];

  return (
    <>
      <PageHeader
        title={translatePlanning(locale, "Configurações")}
        description={translatePlanning(locale, "Renda, contas e categorias.")}
      />

      <SettingsSections
        sections={sections}
        ariaLabel={translatePlanning(locale, "Seções de configurações")}
        initialSection={initialSection}
      />
    </>
  );
}
