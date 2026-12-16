"use client";

import { useActionState } from "react";
import { adminLoginAction, type AdminFormState } from "@/server/actions/admin-auth";
import { SubmitButton } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";

const initialState: AdminFormState = {};

export function AdminLoginForm() {
  const [state, formAction, pending] = useActionState(adminLoginAction, initialState);

  return (
    <form aria-busy={pending} action={formAction} className="space-y-4">
      <Field label="Usuário">
        <Input
          className="min-h-12 min-w-0 max-w-full text-base!"
          name="username"
          type="text"
          autoComplete="username"
          autoFocus
          required
          placeholder="admin"
        />
      </Field>

      <Field label="Senha">
        <Input
          className="min-h-12 min-w-0 max-w-full text-base!"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          placeholder="Sua senha administrativa"
        />
      </Field>

      {state.error ? (
        <p
          role="alert"
          className="rounded-xl bg-[var(--out-soft)] px-3.5 py-2.5 text-[0.8125rem] text-[var(--text-out)]"
        >
          {state.error}
        </p>
      ) : null}

      <SubmitButton className="min-h-11 w-full" pendingLabel="Entrando...">
        Entrar no painel admin
      </SubmitButton>
    </form>
  );
}
