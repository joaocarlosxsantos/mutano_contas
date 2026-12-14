"use client";

import { useEffect, useState, type FormEvent } from "react";
import { CheckCircle2, ExternalLink, Send, TriangleAlert } from "lucide-react";
import { useLocale } from "@/lib/i18n/context";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";

type FeedbackType = "bug" | "enhancement" | "other";

type SubmitOutcome =
  | { mode: "created"; issueNumber: number; issueUrl: string }
  | { mode: "url"; issueUrl: string };

const COPY = {
  "pt-BR": {
    preSubmitNote:
      "Ao enviar, sua mensagem é registrada diretamente ou abre uma página pronta no GitHub para você concluir.",
    typeLabel: "Tipo",
    types: {
      bug: "Bug / Erro",
      enhancement: "Sugestão / Melhoria",
      other: "Outro",
    },
    titleLabel: "Título",
    titlePlaceholder: "Resumo curto (5 a 120 caracteres)",
    descriptionLabel: "Descrição",
    descriptionPlaceholder: "Descreva o que aconteceu ou o que gostaria de melhorar...",
    privacyHint: "Não inclua dados pessoais (nome, e-mail, CPF), senhas ou valores financeiros.",
    pagePathLabel: "Tela ou área relacionada (opcional)",
    pagePathPlaceholder: "Ex.: tela inicial ou lançamentos",
    submit: "Enviar feedback",
    submitting: "Enviando...",
    titleTooShort: "O título precisa ter pelo menos 5 caracteres.",
    descriptionTooShort: "A descrição precisa ter pelo menos 10 caracteres.",
    genericError: "Não foi possível enviar o feedback. Tente novamente.",
    errorsByCode: {
      unauthorized: "Sua sessão expirou. Entre novamente para enviar feedback.",
      invalid_origin: "Não foi possível validar a origem da solicitação. Recarregue a página e tente novamente.",
      rate_limited: "Você atingiu o limite de envios por enquanto. Aguarde alguns minutos e tente novamente.",
      invalid_payload: "Verifique os campos preenchidos e tente novamente.",
      upstream_error: "Não foi possível enviar o feedback agora. Tente novamente mais tarde.",
    },
    createdTitle: "Feedback enviado!",
    createdMessage: "Registro #{number} enviado.",
    urlTitle: "Quase lá! Falta só confirmar no GitHub",
    urlMessage: "Abra o formulário já preenchido no GitHub pelo link abaixo para concluir o envio.",
    openIssue: "Abrir formulário no GitHub",
  },
  en: {
    preSubmitNote:
      "When you submit, your message is sent directly or opens a pre-filled GitHub page for you to finish.",
    typeLabel: "Type",
    types: {
      bug: "Bug / Issue",
      enhancement: "Suggestion / Improvement",
      other: "Other",
    },
    titleLabel: "Title",
    titlePlaceholder: "Short summary (5 to 120 characters)",
    descriptionLabel: "Description",
    descriptionPlaceholder: "Describe what happened or what you would like to improve...",
    privacyHint: "Do not include personal data (name, email), passwords, or financial figures.",
    pagePathLabel: "Related screen or area (optional)",
    pagePathPlaceholder: "e.g. home screen or transactions",
    submit: "Send feedback",
    submitting: "Sending...",
    titleTooShort: "Title must be at least 5 characters.",
    descriptionTooShort: "Description must be at least 10 characters.",
    genericError: "Could not send feedback. Please try again.",
    errorsByCode: {
      unauthorized: "Your session expired. Sign in again to send feedback.",
      invalid_origin: "Could not verify the request origin. Reload the page and try again.",
      rate_limited: "You reached the submission limit for now. Wait a few minutes and try again.",
      invalid_payload: "Please check the form fields and try again.",
      upstream_error: "Could not send feedback right now. Please try again later.",
    },
    createdTitle: "Feedback sent!",
    createdMessage: "Submission #{number} sent.",
    urlTitle: "Almost there! Confirm on GitHub",
    urlMessage: "Open the pre-filled form on GitHub using the link below to finish sending.",
    openIssue: "Open form on GitHub",
  },
} as const;

type FeedbackErrorCode = keyof typeof COPY["pt-BR"]["errorsByCode"];

function resolveErrorMessage(copy: (typeof COPY)[keyof typeof COPY], code?: string): string {
  if (code && code in copy.errorsByCode) {
    return copy.errorsByCode[code as FeedbackErrorCode];
  }
  return copy.genericError;
}

export function FeedbackPanel() {
  const locale = useLocale();
  const copy = locale === "en" ? COPY.en : COPY["pt-BR"];

  const [type, setType] = useState<FeedbackType>("enhancement");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [pagePath, setPagePath] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<SubmitOutcome | null>(null);

  useEffect(() => {
    if (typeof window === "undefined" || window.location.hash !== "#feedback") return;
    const target = document.getElementById("feedback");
    if (!target) return;
    target.scrollIntoView({ behavior: "smooth", block: "start" });
    target.focus({ preventScroll: true });
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setOutcome(null);

    const trimmedTitle = title.trim();
    const trimmedDescription = description.trim();
    const trimmedPath = pagePath.trim();

    if (trimmedTitle.length < 5) {
      setError(copy.titleTooShort);
      return;
    }
    if (trimmedDescription.length < 10) {
      setError(copy.descriptionTooShort);
      return;
    }

    setPending(true);
    try {
      const response = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type,
          title: trimmedTitle,
          description: trimmedDescription,
          ...(trimmedPath ? { pagePath: trimmedPath } : {}),
        }),
      });

      const data = (await response.json().catch(() => null)) as
        | (SubmitOutcome & { code?: string; error?: string })
        | { code?: string; error?: string }
        | null;

      if (!response.ok || !data || !("mode" in data)) {
        setError(resolveErrorMessage(copy, data?.code));
        return;
      }

      setOutcome(data);
      setTitle("");
      setDescription("");
      setPagePath("");
    } catch {
      setError(copy.genericError);
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      <p className="text-xs leading-relaxed text-[var(--text-muted)]">{copy.preSubmitNote}</p>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label={copy.typeLabel}>
          <Select
            name="type"
            value={type}
            onChange={(e) => setType(e.target.value as FeedbackType)}
            disabled={pending}
          >
            <option value="enhancement">{copy.types.enhancement}</option>
            <option value="bug">{copy.types.bug}</option>
            <option value="other">{copy.types.other}</option>
          </Select>
        </Field>

        <Field label={copy.pagePathLabel}>
          <Input
            name="pagePath"
            type="text"
            value={pagePath}
            onChange={(e) => setPagePath(e.target.value)}
            placeholder={copy.pagePathPlaceholder}
            maxLength={200}
            disabled={pending}
          />
        </Field>
      </div>

      <Field label={copy.titleLabel}>
        <Input
          name="title"
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={copy.titlePlaceholder}
          minLength={5}
          maxLength={120}
          required
          disabled={pending}
        />
      </Field>

      <Field label={copy.descriptionLabel} hint={copy.privacyHint}>
        <Textarea
          name="description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder={copy.descriptionPlaceholder}
          minLength={10}
          maxLength={2000}
          rows={4}
          required
          disabled={pending}
        />
      </Field>

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-[var(--text-out)]/40 bg-[var(--out-soft)] px-3 py-2.5 text-sm text-[var(--text-out)]"
        >
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      {outcome ? (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-col gap-2 rounded-xl border border-[var(--acento)]/35 bg-[var(--surface-2)] px-3.5 py-3 text-sm text-[var(--text)]"
        >
          <div className="flex items-center gap-2 font-medium">
            <CheckCircle2 aria-hidden="true" className="size-4 shrink-0 text-[var(--acento)]" />
            <span>{outcome.mode === "created" ? copy.createdTitle : copy.urlTitle}</span>
          </div>
          <p className="text-xs text-[var(--text-muted)]">
            {outcome.mode === "created"
              ? copy.createdMessage.replace("{number}", String(outcome.issueNumber))
              : copy.urlMessage}
          </p>
          <div>
            <a
              href={outcome.issueUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--acento)] underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)]"
            >
              <span>{copy.openIssue}</span>
              <ExternalLink aria-hidden="true" className="size-3.5" />
            </a>
          </div>
        </div>
      ) : null}

      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          <Send aria-hidden="true" className="size-4" />
          <span>{pending ? copy.submitting : copy.submit}</span>
        </Button>
      </div>
    </form>
  );
}
