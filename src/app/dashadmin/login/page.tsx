import { redirect } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { getAdminSession } from "@/server/admin/auth";
import { Card } from "@/components/ui/card";
import { AdminLoginForm } from "./login-form";

export default async function DashAdminLoginPage() {
  const session = await getAdminSession();
  if (session) {
    redirect(session.mustChangePassword ? "/dashadmin/trocar-senha" : "/dashadmin");
  }

  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-8 sm:px-6">
      <div className="min-w-0 w-full max-w-sm">
        <div className="mb-6 flex items-center justify-center gap-2.5 text-[var(--text)]">
          <span className="inline-flex size-10 items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow-sm)]">
            <ShieldCheck aria-hidden="true" className="size-5 text-[var(--acento)]" />
          </span>
          <div>
            <p className="text-sm font-semibold tracking-tight">Mutano Contas</p>
            <p className="text-xs text-[var(--text-muted)]">Monitoramento Administrativo</p>
          </div>
        </div>

        <Card className="p-5 sm:p-7">
          <h1 className="font-display text-display font-semibold tracking-tight">
            Acesso administrativo
          </h1>
          <p className="muted mt-1 mb-6 text-sm">
            Sessão isolada para métricas agregadas do sistema.
          </p>

          <AdminLoginForm />
        </Card>
      </div>
    </main>
  );
}
