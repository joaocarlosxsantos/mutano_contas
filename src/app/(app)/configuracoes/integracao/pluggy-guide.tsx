"use client";

import type { Locale } from "@/lib/i18n/config";
import { translatePlanning } from "@/lib/i18n/dictionaries/planning";
import { useLocale } from "@/lib/i18n/context";
import { useState, type ReactNode } from "react";
import { ExternalLink, ShieldAlert } from "lucide-react";
import { OnboardingMediaSlot } from "@/components/onboarding/media-slot";

export const PLUGGY_PASSPORT_URL = "https://passport.pluggy.ai/acesso-api";

function localizedPLUGGY_SECURITY_NOTICE(locale: Locale) {
  return translatePlanning(locale, "O Client Secret aparece na geração. Guarde-o em um gerenciador seguro e nunca o compartilhe.");
}
export const PLUGGY_SECURITY_NOTICE = localizedPLUGGY_SECURITY_NOTICE("pt-BR");

function localizedpaths(locale: Locale) {
  return [
    {
      id: "personal",
      label: translatePlanning(locale, "Meus próprios dados via Pluggy Passport"),
      description: translatePlanning(locale, "Você conecta seus bancos no Pluggy Passport e gera seu Client ID e Client Secret lá dentro."),
    },
    {
      id: "existing_app",
      label: translatePlanning(locale, "Já tenho Client ID e Client Secret"),
      description: translatePlanning(locale, "Use se você já gerou suas chaves no Pluggy Passport ou já tem uma aplicação liberada."),
    },
  ] as const;
}

function localizedstepMedia(locale: Locale) {
  return [
    {
      src: "/onboarding/02-meu-pluggy.webp",
      alt: translatePlanning(locale, "Exemplo da tela do Pluggy Passport mostrando a conexão de um banco."),
      caption: translatePlanning(locale, "Exemplo · Tela do Pluggy Passport para conectar seus bancos."),
    },
    {
      src: "/onboarding/03-aplicacoes.webp",
      alt: translatePlanning(locale, "Exemplo da área Acesso API do Pluggy Passport exibindo o Client ID."),
      caption: translatePlanning(locale, "Exemplo · Onde gerar suas chaves no Pluggy Passport."),
    },
    {
      src: "/onboarding/04-secret.webp",
      alt: translatePlanning(locale, "Exemplo da geração do Client Secret com o código protegido na tela."),
      caption: translatePlanning(locale, "Exemplo · Geração do Client Secret (mantenha esse código sempre em segredo)."),
    },
    {
      src: "/onboarding/08-colar-validar.webp",
      alt: translatePlanning(locale, "Exemplo dos campos de Client ID e Client Secret preenchidos no Mutano Contas."),
      caption: translatePlanning(locale, "Exemplo · Campos para colar e validar suas chaves no Mutano Contas."),
    },
    {
      src: "/onboarding/06-demo.webp",
      alt: translatePlanning(locale, "Exemplo da conexão no Mutano Contas pela janela de autorização ou colando o itemId."),
      caption: translatePlanning(locale, "Exemplo · Conexão do banco pela janela de autorização ou pelo itemId."),
    },
    {
      src: "/onboarding/09-sync.webp",
      alt: translatePlanning(locale, "Exemplo do resultado da sincronização de contas no Mutano Contas."),
      caption: translatePlanning(locale, "Exemplo · Confirmação da sincronização das suas contas."),
    },
  ];
}

function localizedstepVideos(locale: Locale) {
  return [
    {
      src: "/onboarding/v1-caminho-pluggy.mp4",
      mobileSrc: "/onboarding/v1-caminho-pluggy-mobile.mp4",
      alt: translatePlanning(locale, "Vídeo demonstrativo mostrando a escolha entre Pluggy Passport (uso pessoal) e chaves já geradas."),
      caption: translatePlanning(locale, "Vídeo 1 · Como começar no Pluggy Passport (20–40s)."),
      transcript: translatePlanning(locale, "Resumo do vídeo 1: no Passo 1, escolha \"Meus próprios dados via Pluggy Passport\" se você está conectando seus bancos pela primeira vez. Se já gerou seu Client ID e Client Secret antes, escolha a segunda opção. Depois, clique em \"Próximo passo\"."),
    },
    {
      src: "/onboarding/v2-passport-banco.mp4",
      mobileSrc: "/onboarding/v2-passport-banco-mobile.mp4",
      alt: translatePlanning(locale, "Vídeo demonstrativo mostrando como acessar o Pluggy Passport e conectar um banco com segurança."),
      caption: translatePlanning(locale, "Vídeo 2 · Como conectar seu banco no Pluggy Passport (20–40s)."),
      transcript: translatePlanning(locale, "Resumo do vídeo 2: clique em \"Abrir Pluggy Passport\" para abrir passport.pluggy.ai/acesso-api em uma nova aba, entre na sua conta, escolha seu banco e conclua a autorização oficial no ambiente do próprio banco. Depois, volte para esta página do Mutano Contas."),
    },
    {
      src: "/onboarding/v3-passport-chaves.mp4",
      mobileSrc: "/onboarding/v3-passport-chaves-mobile.mp4",
      alt: translatePlanning(locale, "Vídeo demonstrativo mostrando onde gerar e copiar o Client ID e o Client Secret no Pluggy Passport."),
      caption: translatePlanning(locale, "Vídeo 3 · Como gerar Client ID e Client Secret no Passport (20–40s)."),
      transcript: translatePlanning(locale, "Resumo do vídeo 3: no Pluggy Passport, acesse a área Acesso API, gere suas credenciais, copie o Client ID e salve o Client Secret em um gerenciador de senhas porque ele só aparece na hora da geração."),
    },
    {
      src: "/onboarding/v4-colar-validar.mp4",
      mobileSrc: "/onboarding/v4-colar-validar-mobile.mp4",
      alt: translatePlanning(locale, "Vídeo demonstrativo mostrando como colar o Client ID e o Client Secret no Mutano Contas e validar."),
      caption: translatePlanning(locale, "Vídeo 4 · Como colar e validar suas chaves no Mutano Contas (20–40s)."),
      transcript: translatePlanning(locale, "Resumo do vídeo 4: role até o formulário de credenciais nesta página, cole o Client ID e o Client Secret sem espaços extras ou aspas e clique para salvar e validar."),
    },
    {
      src: "/onboarding/v5-conectar-itemid.mp4",
      mobileSrc: "/onboarding/v5-conectar-itemid-mobile.mp4",
      alt: translatePlanning(locale, "Vídeo demonstrativo mostrando como conectar o banco pelo botão Conectar conta ou colando o itemId do Passport."),
      caption: translatePlanning(locale, "Vídeo 5 · Como conectar a conta ou colar o itemId (20–40s)."),
      transcript: translatePlanning(locale, "Resumo do vídeo 5: o itemId é o código que identifica a conexão do seu banco no Pluggy Passport. Se você já conectou o banco no Passo 2, copie o itemId lá no Passport, cole no campo \"Ou vincule pelo itemId do Passport / Meu Pluggy\" e clique em \"Vincular itemId\". Se preferir conectar na hora, clique em \"Conectar conta\"."),
    },
    {
      src: "/onboarding/v6-sincronizar.mp4",
      mobileSrc: "/onboarding/v6-sincronizar-mobile.mp4",
      alt: translatePlanning(locale, "Vídeo demonstrativo mostrando como vincular contas do banco às contas do Mutano Contas e sincronizar."),
      caption: translatePlanning(locale, "Vídeo 6 · Como vincular contas e sincronizar seus dados (20–40s)."),
      transcript: translatePlanning(locale, "Resumo do vídeo 6: na conexão criada, abra \"Contas vinculadas\", selecione a conta correspondente no Mutano Contas, clique em \"Salvar vínculo\" e depois clique em \"Sincronizar agora\" para conferir o status."),
    },
  ];
}

function StepGuidance({
  locale,
  whatToDo,
  howToDo,
  whyItMatters,
}: {
  locale: Locale;
  whatToDo: string;
  howToDo: ReactNode;
  whyItMatters: string;
}) {
  return (
    <div className="space-y-2 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3 text-xs leading-relaxed">
      <p className="text-[var(--text)]">
        <strong className="font-semibold">{translatePlanning(locale, "O que fazer:")}</strong> {whatToDo}
      </p>
      <div className="text-[var(--text)]">
        <strong className="font-semibold">{translatePlanning(locale, "Como fazer:")}</strong>
        <div className="mt-1">{howToDo}</div>
      </div>
      <p className="text-[var(--text-muted)]">
        <strong className="font-semibold text-[var(--text)]">{translatePlanning(locale, "Por que isso importa:")}</strong> {whyItMatters}
      </p>
    </div>
  );
}

export function PluggyCredentialsGuide() {
  const locale = useLocale();
  const [step, setStep] = useState(1);
  const [path, setPath] = useState<ReturnType<typeof localizedpaths>[number]["id"] | null>(null);
  const selectedPath = localizedpaths(locale).find((item) => item.id === path);
  const media = localizedstepMedia(locale)[step - 1];
  const video = localizedstepVideos(locale)[step - 1];

  return (
    <section className="space-y-4 rounded-2xl border border-[var(--line)] bg-[var(--surface-2)] p-4" aria-labelledby="pluggy-wizard-title">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 id="pluggy-wizard-title" className="text-sm font-semibold text-[var(--text)]">{translatePlanning(locale, "Assistente de configuração Pluggy")}</h3>
          <p className="mt-1 text-xs text-[var(--text-muted)]">{translatePlanning(locale, "Passo")} {step} {translatePlanning(locale, "de 6 · Um passo por vez, sem pressa. Suas chaves não ficam salvas neste guia.")}</p>
        </div>
        <a href={PLUGGY_PASSPORT_URL} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 text-xs font-medium text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]">
          {translatePlanning(locale, "Abrir Pluggy Passport")} <ExternalLink aria-hidden="true" className="size-3.5 text-[var(--text-brand)]" />
        </a>
      </div>

      <div className="h-2 overflow-hidden rounded-full bg-[var(--surface-3)]" role="progressbar" aria-label={translatePlanning(locale, "Progresso do assistente Pluggy")} aria-valuemin={1} aria-valuemax={6} aria-valuenow={step}>
        <div className="h-full rounded-full bg-[var(--acento)] transition-[width] motion-reduce:transition-none" style={{ width: `${(step / 6) * 100}%` }} />
      </div>

      <div aria-live="polite" aria-atomic="true">
        {step === 1 ? <div className="space-y-3">
          <h4 className="text-sm font-semibold text-[var(--text)]">{translatePlanning(locale, "1. Escolha como você vai conectar seus bancos")}</h4>
          <StepGuidance
            locale={locale}
            whatToDo={translatePlanning(locale, "Escolha abaixo se você vai começar pelo Pluggy Passport ou se já tem suas chaves geradas.")}
            howToDo={
              <p>{translatePlanning(locale, "Clique em uma das duas opções abaixo para liberar o próximo passo. Na dúvida, escolha \"Meus próprios dados via Pluggy Passport\".")}</p>
            }
            whyItMatters={translatePlanning(locale, "O Pluggy Passport é o painel oficial onde você autoriza seus bancos com segurança. Client ID e Client Secret são apenas as chaves de acesso do Mutano Contas — nunca são a senha do seu banco.")}
          />
          <div className="grid gap-2 sm:grid-cols-2">
            {localizedpaths(locale).map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={path === item.id}
                onClick={() => setPath(item.id)}
                className={`min-h-20 cursor-pointer rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] ${path === item.id ? "border-[var(--acento)] bg-[var(--surface)]" : "border-[var(--line)] bg-[var(--surface)] hover:border-[var(--line-strong)]"}`}
              >
                <span className="block text-xs font-semibold text-[var(--text)]">{item.label}</span>
                <span className="mt-1 block text-xs leading-relaxed text-[var(--text-muted)]">{item.description}</span>
              </button>
            ))}
          </div>
          <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs leading-relaxed text-[var(--text)]">
            {translatePlanning(locale, "Você não precisa saber programar: a autorização do banco acontece direto no site ou app oficial do seu banco pelo Pluggy Passport.")}
          </p>
        </div> : null}

        {step === 2 ? <div className="space-y-3">
          <h4 className="text-sm font-semibold text-[var(--text)]">{translatePlanning(locale, "2. Conecte seu banco no Pluggy Passport")}</h4>
          <StepGuidance
            locale={locale}
            whatToDo={
              selectedPath?.id === "personal"
                ? translatePlanning(locale, "Entre no Pluggy Passport e conecte pelo menos um banco por lá primeiro.")
                : selectedPath?.id === "existing_app"
                  ? translatePlanning(locale, "Entre no Pluggy Passport e confira se o seu banco já está conectado e autorizado.")
                  : translatePlanning(locale, "Volte ao passo 1 e escolha um caminho para ver o que fazer aqui.")
            }
            howToDo={
              selectedPath?.id === "personal" ? (
                <div className="space-y-2">
                  <ol className="list-decimal space-y-1 pl-5">
                    <li>{translatePlanning(locale, "Abra o Pluggy Passport em uma nova aba usando o botão abaixo.")}</li>
                    <li>{translatePlanning(locale, "Entre na sua conta, escolha seu banco e faça a autorização oficial no ambiente do próprio banco.")}</li>
                    <li>{translatePlanning(locale, "Deixe a aba do Pluggy Passport aberta e volte para esta página do Mutano Contas.")}</li>
                  </ol>
                  <a href={PLUGGY_PASSPORT_URL} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-[var(--line)] bg-[var(--surface-2)] px-3 text-xs font-medium text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]">
                    {translatePlanning(locale, "Abrir Pluggy Passport")} <ExternalLink aria-hidden="true" className="size-3.5 text-[var(--text-brand)]" />
                  </a>
                </div>
              ) : selectedPath?.id === "existing_app" ? (
                <ol className="list-decimal space-y-1 pl-5">
                  <li>{translatePlanning(locale, "Abra o Pluggy Passport e confirme que seu banco aparece como conectado.")}</li>
                  <li>{translatePlanning(locale, "Se precisar, conecte um novo banco por lá antes de continuar.")}</li>
                  <li>{translatePlanning(locale, "Mantenha a aba aberta para copiar suas chaves no próximo passo.")}</li>
                </ol>
              ) : (
                <p>{translatePlanning(locale, "Selecione uma opção no passo 1.")}</p>
              )
            }
            whyItMatters={translatePlanning(locale, "Conectar o banco primeiro no Pluggy Passport garante que seus dados já estejam autorizados quando você vincular tudo no Mutano Contas.")}
          />
        </div> : null}

        {step === 3 ? <div className="space-y-3">
          <h4 className="text-sm font-semibold text-[var(--text)]">{translatePlanning(locale, "3. Gere seu Client ID e Client Secret no Passport")}</h4>
          <StepGuidance
            locale={locale}
            whatToDo={translatePlanning(locale, "Na área Acesso API do Pluggy Passport, gere o seu par de chaves (Client ID e Client Secret).")}
            howToDo={
              <ol className="list-decimal space-y-1 pl-5">
                <li>{translatePlanning(locale, "No Pluggy Passport, abra a área Acesso API (passport.pluggy.ai/acesso-api).")}</li>
                <li>{translatePlanning(locale, "Clique para gerar as chaves e copie o Client ID (o identificador da sua conta).")}</li>
                <li>{translatePlanning(locale, "Copie o Client Secret (a senha secreta de acesso) e salve-o em um lugar seguro.")}</li>
              </ol>
            }
            whyItMatters={translatePlanning(locale, "Client ID e Client Secret são as chaves que dão permissão para o Mutano Contas buscar os dados do seu Pluggy Passport. Sem esse par, a integração não funciona.")}
          />
          <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs leading-relaxed text-[var(--text)]">
            <ShieldAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-300" />
            <p>{localizedPLUGGY_SECURITY_NOTICE(locale)} {translatePlanning(locale, "Se você perder o Client Secret, pode gerar um novo no Pluggy Passport — mas o antigo para de funcionar na hora.")}</p>
          </div>
        </div> : null}

        {step === 4 ? <div className="space-y-3">
          <h4 className="text-sm font-semibold text-[var(--text)]">{translatePlanning(locale, "4. Cole e valide as chaves no Mutano Contas")}</h4>
          <StepGuidance
            locale={locale}
            whatToDo={translatePlanning(locale, "Cole o Client ID e o Client Secret no formulário desta página e salve.")}
            howToDo={
              <ol className="list-decimal space-y-1 pl-5">
                <li>{translatePlanning(locale, "Role até os campos de Client ID e Client Secret nesta mesma página.")}</li>
                <li>{translatePlanning(locale, "Cole somente os códigos, sem aspas, espaços extras ou palavras antes do código.")}</li>
                <li>{translatePlanning(locale, "Clique para salvar e validar. Por segurança, o Client Secret não aparece de novo depois de salvo.")}</li>
              </ol>
            }
            whyItMatters={translatePlanning(locale, "Validar as chaves confirma que o Mutano Contas conseguiu se autenticar no seu Pluggy Passport antes de tentar puxar qualquer dado bancário.")}
          />
          <p className="rounded-lg border border-[var(--line)] bg-[var(--surface)] p-3 text-xs text-[var(--text)]">
            {translatePlanning(locale, "Apareceu a mensagem \"Chaves não autorizadas\"? Confira se o Client ID e o Client Secret são do mesmo par gerado no Pluggy Passport e se não sobrou espaço ao colar.")}
          </p>
        </div> : null}

        {step === 5 ? <div className="space-y-3">
          <h4 className="text-sm font-semibold text-[var(--text)]">{translatePlanning(locale, "5. Conecte sua conta ou cole o itemId")}</h4>
          <StepGuidance
            locale={locale}
            whatToDo={translatePlanning(locale, "Traga a conexão do seu banco para o Mutano Contas usando o código itemId do Pluggy Passport ou o botão \"Conectar conta\".")}
            howToDo={
              <ol className="list-decimal space-y-1 pl-5">
                <li>{translatePlanning(locale, "Se você já autorizou seu banco no Pluggy Passport no Passo 2, copie lá na lista de conexões do Passport o itemId (o código identificador da conexão do seu banco).")}</li>
                <li>{translatePlanning(locale, "Cole esse código no campo \"Ou vincule pelo itemId do Passport / Meu Pluggy\" e clique em \"Vincular itemId\" — assim você não precisa conectar o banco de novo.")}</li>
                <li>{translatePlanning(locale, "Se preferir conectar um banco na hora sem sair desta tela, clique em \"Conectar conta\" para abrir a janela de autorização do banco.")}</li>
              </ol>
            }
            whyItMatters={translatePlanning(locale, "O itemId funciona como o endereço da conexão do seu banco no Pluggy Passport. Sem vincular pelo itemId ou pelo botão \"Conectar conta\", o Mutano Contas não sabe qual banco deve importar.")}
          />
          <p className="rounded-lg border border-[var(--line)] bg-[var(--surface)] p-3 text-xs text-[var(--text)]">
            {translatePlanning(locale, "Ver \"Conexão autorizada\" significa que o banco liberou o acesso. No próximo passo você escolhe onde cada conta vai cair e sincroniza.")}
          </p>
        </div> : null}

        {step === 6 ? <div className="space-y-3">
          <h4 className="text-sm font-semibold text-[var(--text)]">{translatePlanning(locale, "6. Vincule as contas e sincronize seus dados")}</h4>
          <StepGuidance
            locale={locale}
            whatToDo={translatePlanning(locale, "Abra \"Contas vinculadas\", ligue cada conta do banco à conta certa no Mutano Contas, clique em \"Salvar vínculo\" e rode \"Sincronizar agora\".")}
            howToDo={
              <ol className="list-decimal space-y-1 pl-5">
                <li>{translatePlanning(locale, "Na seção da conexão criada, clique em \"Contas vinculadas\".")}</li>
                <li>{translatePlanning(locale, "Selecione a conta correspondente no Mutano Contas para cada conta bancária (corrente ou cartão) e clique em \"Salvar vínculo\".")}</li>
                <li>{translatePlanning(locale, "Feche o painel e clique em \"Sincronizar agora\", depois confira o status de cada conta.")}</li>
              </ol>
            }
            whyItMatters={translatePlanning(locale, "Vincular contas garante que compras no cartão, PIX e saldos entrem na conta correta do Mutano Contas sem misturar nada.")}
          />
          <ul className="list-disc space-y-1 pl-5 text-xs leading-relaxed text-[var(--text-muted)]">
            <li><strong>{translatePlanning(locale, "Chaves não autorizadas:")}</strong> {translatePlanning(locale, "confira se o Client ID e o Client Secret são do mesmo par gerado no Pluggy Passport.")}</li>
            <li><strong>{translatePlanning(locale, "Autorização pendente no banco:")}</strong> {translatePlanning(locale, "conclua a confirmação no app ou site oficial do banco.")}</li>
            <li><strong>{translatePlanning(locale, "Conexão expirada:")}</strong> {translatePlanning(locale, "renove o acesso no Pluggy Passport ou abra a janela de autorização novamente.")}</li>
            <li><strong>{translatePlanning(locale, "Instabilidade ou limite:")}</strong> {translatePlanning(locale, "aguarde alguns minutos antes de clicar em sincronizar de novo.")}</li>
          </ul>
          <p className="text-xs text-[var(--text-muted)]">{translatePlanning(locale, "Tudo pronto! Depois, revise suas categorias e orçamentos para organizar os lançamentos importados.")}</p>
        </div> : null}
      </div>

      <OnboardingMediaSlot key={media.src} src={media.src} alt={media.alt} caption={media.caption} />
      <OnboardingMediaSlot key={video.src} type="video" src={video.src} mobileSrc={video.mobileSrc} alt={video.alt} caption={video.caption} transcript={video.transcript} />

      <div className="flex items-center justify-between gap-2 border-t border-[var(--line)] pt-3">
        <button type="button" disabled={step === 1} onClick={() => setStep((value) => Math.max(1, value - 1))} className="inline-flex min-h-11 cursor-pointer items-center rounded-lg px-3 text-xs font-medium text-[var(--text-muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)] disabled:cursor-not-allowed disabled:opacity-50">{translatePlanning(locale, "Voltar")}</button>
        <button type="button" onClick={() => setStep((value) => Math.min(6, value + 1))} disabled={step === 6 || (step === 1 && !path)} className="inline-flex min-h-11 cursor-pointer items-center rounded-xl bg-[var(--acento)] px-4 text-xs font-semibold text-[var(--on-acento)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)] disabled:cursor-not-allowed disabled:opacity-50">{step === 6 ? translatePlanning(locale, "Assistente concluído") : translatePlanning(locale, "Próximo passo")}</button>
      </div>
    </section>
  );
}
