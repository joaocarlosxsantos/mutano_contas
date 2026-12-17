import Link from "next/link";
import {
  Activity,
  ArrowLeftRight,
  Database,
  Eye,
  KeyRound,
  LogOut,
  ShieldCheck,
  Users,
} from "lucide-react";
import { adminLogoutAction } from "@/server/actions/admin-auth";
import { requireAdminSession } from "@/server/admin/auth";
import { getAdminDashboardMetrics } from "@/server/admin/metrics";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { AdminCharts } from "@/components/dashadmin/admin-charts";
import { UserGrowthTimeline } from "@/components/dashadmin/user-growth-timeline";
import { UsersTable } from "@/components/dashadmin/users-table";

function fmt(value: number): string {
  return value.toLocaleString("pt-BR");
}

export default async function DashAdminPage() {
  const session = await requireAdminSession();
  const metrics = await getAdminDashboardMetrics();

  const adoptionItems = [
    { label: "Contas", value: metrics.adoption.accounts },
    { label: "Cartões de crédito", value: metrics.adoption.creditCards },
    { label: "Metas", value: metrics.adoption.goals },
    { label: "Orçamentos", value: metrics.adoption.budgets },
    { label: "Dívidas", value: metrics.adoption.debts },
    { label: "Contas a pagar", value: metrics.adoption.bills },
    { label: "Grupos compartilhados", value: metrics.adoption.sharedGroups },
    { label: "Importações (CSV/OFX)", value: metrics.adoption.importBatches },
    { label: "Open Finance ativas", value: metrics.adoption.openFinanceActive },
    { label: "Open Finance com erro", value: metrics.adoption.openFinanceError },
    { label: "Vínculos Telegram", value: metrics.adoption.telegramLinks },
    { label: "Inscrições Push PWA", value: metrics.adoption.pushSubscriptions },
    { label: "Credenciais IA", value: metrics.adoption.aiCredentials },
  ];

  return (
    <div className="mx-auto min-w-0 max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <header className="flex min-w-0 flex-wrap items-center justify-between gap-4 rounded-2xl border border-[var(--line)] bg-[var(--surface)] px-4 py-3.5 shadow-[var(--shadow-sm)] sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-[var(--in-soft)] text-[var(--acento)]">
            <ShieldCheck aria-hidden="true" className="size-5" />
          </span>
          <div className="min-w-0">
            <h1 className="truncate font-display text-lg font-semibold tracking-tight sm:text-xl">
              Painel Admin — Mutano Contas
            </h1>
            <p className="truncate text-xs text-[var(--text-muted)]">
              Sessão: <span className="font-medium text-[var(--text)]">{session.username}</span> ·
              Monitoramento administrativo · Acesso restrito
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--surface-2)] px-3 py-1.5 text-xs font-medium text-[var(--text)]"
            title={`Verificado em ${metrics.health.checkedAt}`}
          >
            <Database
              aria-hidden="true"
              className={`size-3.5 ${metrics.health.dbOk ? "text-[var(--text-in)]" : "text-[var(--text-out)]"}`}
            />
            {metrics.health.dbOk ? `Banco OK (${metrics.health.latencyMs} ms)` : "Banco indisponível"}
          </span>

          <Link
            href="/dashadmin/trocar-senha"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-[var(--line-strong)] bg-[var(--surface-2)] px-3 text-[0.8125rem] font-medium text-[var(--text)] transition-colors hover:bg-[var(--surface-3)] md:h-9 md:min-h-0"
          >
            <KeyRound aria-hidden="true" className="size-3.5" />
            Trocar senha
          </Link>

          <form action={adminLogoutAction}>
            <Button type="submit" variant="ghost" size="sm">
              <LogOut aria-hidden="true" className="size-3.5" />
              Sair
            </Button>
          </form>
        </div>
      </header>

      <main className="space-y-6">
      <section aria-label="Indicadores principais" className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <div className="flex items-start justify-between gap-2">
            <p className="text-xs font-medium text-[var(--text-muted)]">Usuários cadastrados</p>
            <Users aria-hidden="true" className="size-4 shrink-0 text-[var(--acento)]" />
          </div>
          <p className="tnum mt-2 text-3xl font-semibold tracking-tight">{fmt(metrics.users.total)}</p>
          <p className="mt-2 text-xs text-[var(--text-muted)]">
            +{fmt(metrics.users.last7d)} em 7d · +{fmt(metrics.users.last30d)} em 30d ·{" "}
            {metrics.users.onboardedPct}% onboarded
          </p>
        </Card>

        <Card>
          <div className="flex items-start justify-between gap-2">
            <p className="text-xs font-medium text-[var(--text-muted)]">Acessos (30 dias)</p>
            <Eye aria-hidden="true" className="size-4 shrink-0 text-[var(--text-info)]" />
          </div>
          <p className="tnum mt-2 text-3xl font-semibold tracking-tight">
            {fmt(metrics.access.last30d)}
          </p>
          <p className="mt-2 text-xs text-[var(--text-muted)]">
            Hoje: {fmt(metrics.access.today)} · 7 dias: {fmt(metrics.access.last7d)}
          </p>
        </Card>

        <Card>
          <div className="flex items-start justify-between gap-2">
            <p className="text-xs font-medium text-[var(--text-muted)]">Transações registradas</p>
            <ArrowLeftRight aria-hidden="true" className="size-4 shrink-0 text-[var(--acento)]" />
          </div>
          <p className="tnum mt-2 text-3xl font-semibold tracking-tight">
            {fmt(metrics.transactions.total)}
          </p>
          <p className="mt-2 text-xs text-[var(--text-muted)]">
            7d: {fmt(metrics.transactions.last7d)} · 30d: {fmt(metrics.transactions.last30d)}
          </p>
        </Card>

        <Card>
          <div className="flex items-start justify-between gap-2">
            <p className="text-xs font-medium text-[var(--text-muted)]">Usuários ativos</p>
            <Activity aria-hidden="true" className="size-4 shrink-0 text-[var(--text-in)]" />
          </div>
          <p className="tnum mt-2 text-3xl font-semibold tracking-tight">
            {fmt(metrics.users.active30d)}
          </p>
          <p className="mt-2 text-xs text-[var(--text-muted)]">
            Últimos 7d: {fmt(metrics.users.active7d)} · Últimos 30d: {fmt(metrics.users.active30d)}
          </p>
        </Card>
      </section>

      <section aria-label="Linha do tempo de crescimento de usuários">
        <UserGrowthTimeline timeline={metrics.users.growthTimeline} />
      </section>

      <section aria-label="Gráficos de tendências">
        <AdminCharts
          accessDaily30d={metrics.access.daily30d}
          usersDaily30d={metrics.users.dailyNew30d}
          txDaily30d={metrics.transactions.daily30d}
          txByOrigin={metrics.transactions.byOrigin}
          usersByProfile={metrics.users.byUsageProfile}
        />
      </section>

      <section className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader
            title="Adoção de recursos"
            subtitle="Totais agregados por módulo do produto"
          />
          <dl className="grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
            {adoptionItems.map((item) => (
              <div
                key={item.label}
                className="min-w-0 rounded-xl border border-[var(--line)] bg-[var(--surface-2)] px-3 py-2.5"
              >
                <dt className="truncate text-xs text-[var(--text-muted)]">{item.label}</dt>
                <dd className="tnum mt-1 text-lg font-semibold text-[var(--text)]">
                  {fmt(item.value)}
                </dd>
              </div>
            ))}
          </dl>
        </Card>

        <Card>
          <CardHeader
            title="Top 10 páginas (30d)"
            subtitle="Rotas normalizadas sem parâmetros pessoais"
          />
          {metrics.access.topRoutes30d.length === 0 ? (
            <p className="rounded-xl border border-[var(--line)] bg-[var(--surface-2)] px-3.5 py-6 text-center text-sm text-[var(--text-muted)]">
              Nenhum acesso registrado nos últimos 30 dias.
            </p>
          ) : (
            <ol className="space-y-2">
              {metrics.access.topRoutes30d.map((item, idx) => (
                <li
                  key={item.route}
                  className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-[var(--line)] px-3 py-2 text-sm"
                >
                  <span className="min-w-0 truncate font-mono text-xs text-[var(--text)]">
                    {idx + 1}. {item.route}
                  </span>
                  <span className="tnum shrink-0 font-semibold text-[var(--text)]">
                    {fmt(item.views)}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </section>

      <section aria-label="Listagem de usuários">
        <UsersTable
          items={metrics.userList.items}
          limit={metrics.userList.limit}
          truncated={metrics.userList.truncated}
          loadError={metrics.userList.loadError}
        />
      </section>
      </main>
    </div>
  );
}
