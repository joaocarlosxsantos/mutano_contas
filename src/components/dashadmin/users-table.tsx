"use client";

import { useState } from "react";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import type { AdminUserListItem } from "@/server/admin/metrics";

type ProfileFilter = "all" | "integracao_total" | "hibrido" | "manual";
type StatusFilter = "all" | "onboarded" | "pending";

const PAGE_SIZE = 15;

const PROFILE_LABELS: Record<string, string> = {
  integracao_total: "Integração total",
  hibrido: "Híbrido",
  manual: "Manual",
};

const dateFormatter = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

const dateTimeFormatter = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

function formatDate(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "—";
  return dateFormatter.format(parsed);
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "Nunca";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "Nunca";
  return dateTimeFormatter.format(parsed).replace(",", "");
}

function profileLabel(profile: string): string {
  return PROFILE_LABELS[profile] ?? profile;
}

export function UsersTable({
  items,
  limit,
  truncated,
  loadError = false,
}: {
  items: AdminUserListItem[];
  limit: number;
  truncated: boolean;
  loadError?: boolean;
}) {
  const [search, setSearch] = useState("");
  const [profileFilter, setProfileFilter] = useState<ProfileFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [page, setPage] = useState(1);

  const normalizedQuery = search.trim().toLowerCase();

  const filtered = items.filter((user) => {
    if (profileFilter !== "all" && user.usageProfile !== profileFilter) {
      return false;
    }
    if (statusFilter === "onboarded" && !user.onboarded) {
      return false;
    }
    if (statusFilter === "pending" && user.onboarded) {
      return false;
    }
    if (normalizedQuery) {
      const nameMatch = user.name.toLowerCase().includes(normalizedQuery);
      const emailMatch = user.email.toLowerCase().includes(normalizedQuery);
      if (!nameMatch && !emailMatch) return false;
    }
    return true;
  });

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const startIndex = (currentPage - 1) * PAGE_SIZE;
  const pageItems = filtered.slice(startIndex, startIndex + PAGE_SIZE);

  const hasActiveFilters =
    normalizedQuery !== "" || profileFilter !== "all" || statusFilter !== "all";

  function handleSearchChange(value: string) {
    setSearch(value);
    setPage(1);
  }

  function handleProfileChange(value: ProfileFilter) {
    setProfileFilter(value);
    setPage(1);
  }

  function handleStatusChange(value: StatusFilter) {
    setStatusFilter(value);
    setPage(1);
  }

  function resetFilters() {
    setSearch("");
    setProfileFilter("all");
    setStatusFilter("all");
    setPage(1);
  }

  return (
    <Card>
      <CardHeader
        title="Usuários cadastrados"
        subtitle={
          <span>
            <span className="tnum font-medium text-[var(--text)]">
              {filtered.length.toLocaleString("pt-BR")}
            </span>{" "}
            {filtered.length === 1 ? "usuário encontrado" : "usuários encontrados"}
            {truncated ? (
              <span className="text-[var(--text-muted)]">
                {" "}
                · Exibindo os {limit.toLocaleString("pt-BR")} mais recentes
              </span>
            ) : null}
          </span>
        }
      />

      <div className="mb-4 flex min-w-0 flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative min-w-0 flex-1">
          <label htmlFor="dashadmin-users-search" className="sr-only">
            Buscar usuário por nome ou e-mail
          </label>
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--text-muted)]"
          />
          <input
            id="dashadmin-users-search"
            type="search"
            value={search}
            onChange={(e) => handleSearchChange(e.target.value)}
            placeholder="Buscar por nome ou e-mail…"
            aria-label="Buscar usuário por nome ou e-mail"
            className="min-h-11 w-full rounded-xl border border-[var(--line-strong)] bg-[var(--surface-2)] pr-3 pl-9 text-sm text-[var(--text)] placeholder:text-[var(--text-muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)] md:min-h-9"
          />
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <div className="min-w-0">
            <label htmlFor="dashadmin-users-profile" className="sr-only">
              Filtrar por perfil de uso
            </label>
            <select
              id="dashadmin-users-profile"
              value={profileFilter}
              onChange={(e) => handleProfileChange(e.target.value as ProfileFilter)}
              aria-label="Filtrar por perfil de uso"
              className="min-h-11 cursor-pointer rounded-xl border border-[var(--line-strong)] bg-[var(--surface-2)] px-3 text-xs font-medium text-[var(--text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)] md:min-h-9"
            >
              <option value="all">Perfil: Todos</option>
              <option value="integracao_total">Integração total</option>
              <option value="hibrido">Híbrido</option>
              <option value="manual">Manual</option>
            </select>
          </div>

          <div
            role="group"
            aria-label="Filtrar por status de onboarding"
            className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-1"
          >
            {(
              [
                { key: "all", label: "Todos" },
                { key: "onboarded", label: "Onboarded" },
                { key: "pending", label: "Pendente" },
              ] as const
            ).map((opt) => {
              const active = statusFilter === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleStatusChange(opt.key)}
                  className={`inline-flex min-h-11 cursor-pointer items-center justify-center rounded-lg px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)] md:min-h-9 ${
                    active
                      ? "bg-[var(--acento)] text-[var(--on-acento)]"
                      : "text-[var(--text-muted)] hover:bg-[var(--surface-3)] hover:text-[var(--text)]"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {loadError ? (
        <div
          role="alert"
          className="rounded-xl border border-[var(--text-out)]/40 bg-[var(--out-soft)] px-4 py-6 text-center"
        >
          <p className="text-sm font-medium text-[var(--text-out)]">
            Não foi possível carregar a listagem de usuários.
          </p>
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-2)] px-4 py-8 text-center">
          <p className="text-sm font-medium text-[var(--text)]">
            Nenhum usuário cadastrado ainda.
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Os usuários aparecerão aqui assim que realizarem o cadastro.
          </p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-2)] px-4 py-8 text-center">
          <p className="text-sm font-medium text-[var(--text)]">
            Nenhum usuário corresponde aos filtros atuais.
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Ajuste a busca ou limpe os filtros para visualizar a lista.
          </p>
          {hasActiveFilters ? (
            <div className="mt-4">
              <Button type="button" variant="secondary" size="sm" onClick={resetFilters}>
                Limpar filtros
              </Button>
            </div>
          ) : null}
        </div>
      ) : (
        <>
          {/* Mobile (< md): cards compactos */}
          <ul className="space-y-2.5 md:hidden">
            {pageItems.map((user) => (
              <li
                key={user.id}
                className="min-w-0 rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-3"
              >
                <div className="flex min-w-0 items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[var(--text)]">
                      {user.name || "Sem nome"}
                    </p>
                    <p className="truncate text-xs text-[var(--text-muted)]">{user.email}</p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      user.onboarded
                        ? "bg-[var(--in-soft)] text-[var(--text-in)]"
                        : "border border-[var(--line)] bg-[var(--surface)] text-[var(--text-muted)]"
                    }`}
                  >
                    {user.onboarded ? "Onboarded" : "Pendente"}
                  </span>
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="rounded-md border border-[var(--line)] bg-[var(--surface)] px-2 py-0.5 text-[var(--text)]">
                    {profileLabel(user.usageProfile)}
                  </span>
                  {user.hasOpenFinance ? (
                    <span className="rounded-md bg-[var(--surface-2)] px-2 py-0.5 font-medium text-[var(--text-info)]">
                      Pluggy
                    </span>
                  ) : null}
                  {user.hasTelegram ? (
                    <span className="rounded-md bg-[var(--surface-2)] px-2 py-0.5 font-medium text-[var(--acento)]">
                      Telegram
                    </span>
                  ) : null}
                </div>

                <dl className="mt-2.5 grid grid-cols-2 gap-2 border-t border-[var(--line)] pt-2 text-xs">
                  <div className="min-w-0">
                    <dt className="text-[11px] text-[var(--text-muted)]">Atividade</dt>
                    <dd className="tnum truncate font-medium text-[var(--text)]">
                      {user.transactionsCount.toLocaleString("pt-BR")} tx ·{" "}
                      {user.accountsCount.toLocaleString("pt-BR")} contas
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-[11px] text-[var(--text-muted)]">Cadastro</dt>
                    <dd className="tnum truncate font-medium text-[var(--text)]">
                      {formatDate(user.createdAt)}
                    </dd>
                  </div>
                  <div className="col-span-2 min-w-0">
                    <dt className="text-[11px] text-[var(--text-muted)]">Último acesso</dt>
                    <dd className="tnum truncate font-medium text-[var(--text)]">
                      {formatDateTime(user.lastLoginAt)}
                    </dd>
                  </div>
                </dl>
              </li>
            ))}
          </ul>

          {/* Desktop (md+): tabela acessível */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[720px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--line)] text-xs font-medium text-[var(--text-muted)]">
                  <th scope="col" className="py-2.5 pr-4">
                    Usuário
                  </th>
                  <th scope="col" className="px-3 py-2.5">
                    Perfil
                  </th>
                  <th scope="col" className="px-3 py-2.5">
                    Status
                  </th>
                  <th scope="col" className="px-3 py-2.5">
                    Atividade
                  </th>
                  <th scope="col" className="px-3 py-2.5">
                    Cadastro
                  </th>
                  <th scope="col" className="py-2.5 pl-3 text-right">
                    Último acesso
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {pageItems.map((user) => (
                  <tr key={user.id} className="hover:bg-[var(--surface-2)]/60">
                    <td className="max-w-[260px] py-3 pr-4">
                      <p className="truncate font-medium text-[var(--text)]">
                        {user.name || "Sem nome"}
                      </p>
                      <p className="truncate text-xs text-[var(--text-muted)]">{user.email}</p>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-xs text-[var(--text)]">
                      {profileLabel(user.usageProfile)}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            user.onboarded
                              ? "bg-[var(--in-soft)] text-[var(--text-in)]"
                              : "border border-[var(--line)] bg-[var(--surface-2)] text-[var(--text-muted)]"
                          }`}
                        >
                          {user.onboarded ? "Onboarded" : "Pendente"}
                        </span>
                        {user.hasOpenFinance ? (
                          <span className="rounded-md bg-[var(--surface-2)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-info)]">
                            Pluggy
                          </span>
                        ) : null}
                        {user.hasTelegram ? (
                          <span className="rounded-md bg-[var(--surface-2)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--acento)]">
                            Telegram
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="tnum whitespace-nowrap px-3 py-3 text-xs text-[var(--text)]">
                      {user.transactionsCount.toLocaleString("pt-BR")} tx ·{" "}
                      {user.accountsCount.toLocaleString("pt-BR")} contas
                    </td>
                    <td className="tnum whitespace-nowrap px-3 py-3 text-xs text-[var(--text-muted)]">
                      {formatDate(user.createdAt)}
                    </td>
                    <td className="tnum whitespace-nowrap py-3 pl-3 text-right text-xs text-[var(--text-muted)]">
                      {formatDateTime(user.lastLoginAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {totalPages > 1 ? (
            <div className="mt-4 flex min-w-0 flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] pt-4">
              <p className="tnum text-xs text-[var(--text-muted)]">
                Página {currentPage} de {totalPages}
              </p>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={currentPage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="min-h-11 md:min-h-9"
                >
                  Anterior
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={currentPage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="min-h-11 md:min-h-9"
                >
                  Próxima
                </Button>
              </div>
            </div>
          ) : null}
        </>
      )}
    </Card>
  );
}
