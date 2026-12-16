"use client";

import { useActionState } from "react";
import { adminChangePasswordAction, type AdminFormState } from "@/server/actions/admin-auth";
import { SubmitButton } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";

const initialState: AdminFormState = {};

export function ChangePasswordForm() {
  const [state, formAction, pending] = useActionState(adminChangePasswordAction, initialState);

  return (
    <form aria-busy={pending} action={formAction} className="space-y-4">
      <Field label="Senha atual">
        <Input
          className="min-h-12 min-w-0 max-w-full text-base!"
          name="currentPassword"
          type="password"
          autoComplete="current-password"
          autoFocus
          required
        />
      </Field>

      <Field label="Nova senha" hint="Mínimo de 8 caracteres. Não use 'admin'.">
        <Input
          className="min-h-12 min-w-0 max-w-full text-base!"
          name="newPassword"
          type="password"
          autoComplete="new-password"
          minLength={8}
          maxLength={128}
          required
        />
      </Field>

      <Field label="Confirmar nova senha">
        <Input
          className="min-h-12 min-w-0 max-w-full text-base!"
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          minLength={8}
          maxLength={128}
          required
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

      <SubmitButton className="min-h-11 w-full" pendingLabel="Atualizando senha...">
        Salvar nova senha
      </SubmitButton>
    </form>
  );
}
