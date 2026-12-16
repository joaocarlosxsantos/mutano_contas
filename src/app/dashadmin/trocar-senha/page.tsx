import Link from "next/link";
import { KeyRound, LogOut } from "lucide-react";
import { requireAdminSession } from "@/server/admin/auth";
import { adminLogoutAction } from "@/server/actions/admin-auth";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ChangePasswordForm } from "./change-password-form";

export default async function DashAdminChangePasswordPage() {
  const session = await requireAdminSession({ allowPasswordChangeOnly: true });

  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-8 sm:px-6">
      <div className="min-w-0 w-full max-w-md space-y-4">
        <Card className="p-5 sm:p-7">
          <div className="mb-4 flex items-center gap-2.5">
            <span className="inline-flex size-9 items-center justify-center rounded-xl bg-[var(--surface-2)]">
              <KeyRound aria-hidden="true" className="size-4 text-[var(--acento)]" />
            </span>
            <div>
              <h1 className="font-display text-xl font-semibold tracking-tight">
                Trocar senha admin
              </h1>
              <p className="text-xs text-[var(--text-muted)]">
                Conta: <span className="font-medium text-[var(--text)]">{session.username}</span>
              </p>
            </div>
          </div>

          {session.mustChangePassword ? (
            <div
              role="status"
              className="mb-5 rounded-xl border border-[var(--line-strong)] bg-[var(--warn-soft)] px-3.5 py-3 text-xs leading-relaxed text-[var(--text-warn)]"
            >
              Primeiro acesso obrigatório: defina uma nova senha antes de acessar o painel de
              monitoramento.
            </div>
          ) : null}

          <ChangePasswordForm />
        </Card>

        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          {!session.mustChangePassword ? (
            <Link
              href="/dashadmin"
              className="inline-flex min-h-11 items-center text-sm font-medium text-[var(--acento)] hover:underline"
            >
              Voltar ao painel
            </Link>
          ) : (
            <span />
          )}

          <form action={adminLogoutAction}>
            <Button type="submit" variant="ghost" size="sm">
              <LogOut aria-hidden="true" className="size-4" />
              Sair
            </Button>
          </form>
        </div>
      </div>
    </main>
  );
}
