"use client";

import type { Locale } from "@/lib/i18n/config";
import { translatePlanning } from "@/lib/i18n/dictionaries/planning";
import { useLocale } from "@/lib/i18n/context";
import { useState, type ReactNode } from "react";
import { ExternalLink, ShieldAlert } from "lucide-react";
import { OnboardingMediaSlot } from "@/components/onboarding/media-slot";

export const PLUGGY_DASHBOARD_URL = "https://dashboard.pluggy.ai";
export const MEU_PLUGGY_URL = "https://meu.pluggy.ai";
function localizedPLUGGY_SECURITY_NOTICE(locale: Locale) {
  return translatePlanning(locale, "O Client Secret aparece na geração. Guarde-o em um gerenciador seguro e nunca o compartilhe.");
}
export const PLUGGY_SECURITY_NOTICE = localizedPLUGGY_SECURITY_NOTICE("pt-BR");

function localizedpaths(locale: Locale) {
  return [
    {
      id: "personal",
      label: translatePlanning(locale, "Meus próprios dados via Meu Pluggy"),
      description: translatePlanning(locale, "Você conecta seus bancos no Meu Pluggy (painel pessoal) e usa as chaves da aplicação criada para você."),
    },
    {
      id: "existing_app",
      label: translatePlanning(locale, "Já tenho uma aplicação habilitada"),
      description: translatePlanning(locale, "Use apenas se você já tem uma aplicação liberada pela Pluggy para o seu tipo de uso."),
    },
  ] as const;
}

function localizedstepMedia(locale: Locale) {
  return [
    { src: "/onboarding/02-meu-pluggy.webp", alt: translatePlanning(locale, "Exemplo da tela inicial do Meu Pluggy mostrando a conexão de um banco."), caption: translatePlanning(locale, "Exemplo · Tela do Meu Pluggy para conectar seus bancos.") },
    { src: "/onboarding/03-aplicacoes.webp", alt: translatePlanning(locale, "Exemplo do Dashboard Pluggy exibindo a lista de aplicações e o Client ID."), caption: translatePlanning(locale, "Exemplo · Onde encontrar suas aplicações no Dashboard Pluggy.") },
    { src: "/onboarding/04-secret.webp", alt: translatePlanning(locale, "Exemplo da geração do Client Secret com o código protegido na tela."), caption: translatePlanning(locale, "Exemplo · Geração do Client Secret (mantenha esse código sempre em segredo).") },
    { src: "/onboarding/08-colar-validar.webp", alt: translatePlanning(locale, "Exemplo dos campos de Client ID e Client Secret preenchidos no Mutano Contas."), caption: translatePlanning(locale, "Exemplo · Campos para colar e validar suas chaves no Mutano Contas.") },
    { src: "/onboarding/06-demo.webp", alt: translatePlanning(locale, "Exemplo da janela de autorização do banco com a opção MeuPluggy selecionada."), caption: translatePlanning(locale, "Exemplo · Escolha do conector na janela de autorização do banco.") },
    { src: "/onboarding/09-sync.webp", alt: translatePlanning(locale, "Exemplo do resultado da sincronização de contas no Mutano Contas."), caption: translatePlanning(locale, "Exemplo · Confirmação da sincronização das suas contas.") },
  ];
}

function localizedstepVideos(locale: Locale) {
  return [
    {
      src: "/onboarding/v1-caminho-pluggy.webm",
      alt: translatePlanning(locale, "Vídeo demonstrativo mostrando a escolha entre Meu Pluggy (uso pessoal) e aplicação já habilitada."),
      caption: translatePlanning(locale, "Vídeo 1 · Como escolher o melhor caminho para você (20–40s)."),
      transcript: translatePlanning(locale, "Resumo do vídeo 1: no Passo 1, escolha \"Meus próprios dados via Meu Pluggy\" se você vai conectar seus bancos pessoais. Só escolha a segunda opção se você já tiver uma aplicação liberada na Pluggy. Depois, clique em \"Próximo passo\"."),
    },
    {
      src: "/onboarding/v2-meu-pluggy.webm",
      alt: translatePlanning(locale, "Vídeo demonstrativo mostrando como acessar o Meu Pluggy e autorizar um banco com segurança."),
      caption: translatePlanning(locale, "Vídeo 2 · Como preparar seu acesso no Meu Pluggy (20–40s)."),
      transcript: translatePlanning(locale, "Resumo do vídeo 2: clique para abrir o Meu Pluggy em uma nova aba, entre na sua conta, escolha seu banco e conclua a autorização oficial no ambiente do próprio banco. Quando terminar, volte para esta página do Mutano Contas."),
    },
    {
      src: "/onboarding/v3-aplicacao-chaves.webm",
      alt: translatePlanning(locale, "Vídeo demonstrativo mostrando onde copiar o Client ID e gerar o Client Secret no Dashboard Pluggy."),
      caption: translatePlanning(locale, "Vídeo 3 · Como pegar o Client ID e o Client Secret (20–40s)."),
      transcript: translatePlanning(locale, "Resumo do vídeo 3: no Dashboard Pluggy, abra Applications, clique na sua aplicação, copie o Client ID e gere o Client Secret. Guarde o Client Secret em um gerenciador de senhas porque ele só aparece na hora da geração."),
    },
    {
      src: "/onboarding/v4-colar-validar.webm",
      alt: translatePlanning(locale, "Vídeo demonstrativo mostrando como colar o Client ID e o Client Secret no Mutano Contas e validar."),
      caption: translatePlanning(locale, "Vídeo 4 · Como colar e validar suas chaves no Mutano Contas (20–40s)."),
      transcript: translatePlanning(locale, "Resumo do vídeo 4: role até o formulário de credenciais nesta página, cole o Client ID e o Client Secret sem espaços extras ou aspas e clique para salvar e validar."),
    },
    {
      src: "/onboarding/v5-widget-conectar.webm",
      alt: translatePlanning(locale, "Vídeo demonstrativo mostrando como abrir a janela de autorização do banco pelo Mutano Contas."),
      caption: translatePlanning(locale, "Vídeo 5 · Como conectar pela janela de autorização do banco (20–40s)."),
      transcript: translatePlanning(locale, "Resumo do vídeo 5: clique no botão de conectar conta nesta página para abrir a janela de autorização do banco, escolha o conector MeuPluggy (ou seu banco) e conclua até aparecer \"Conexão autorizada\"."),
    },
    {
      src: "/onboarding/v6-sincronizar.webm",
      alt: translatePlanning(locale, "Vídeo demonstrativo mostrando como vincular contas do banco às contas do Mutano Contas e sincronizar."),
      caption: translatePlanning(locale, "Vídeo 6 · Como vincular contas e sincronizar seus dados (20–40s)."),
      transcript: translatePlanning(locale, "Resumo do vídeo 6: selecione a conexão criada, ligue cada conta bancária à conta correspondente no Mutano Contas, clique em \"Sincronizar agora\" e confira o status de cada conta."),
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
        <a href={PLUGGY_DASHBOARD_URL} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 text-xs font-medium text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]">
          {translatePlanning(locale, "Abrir Dashboard Pluggy")} <ExternalLink aria-hidden="true" className="size-3.5 text-[var(--text-brand)]" />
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
            whatToDo={translatePlanning(locale, "Escolha abaixo se você vai usar o Meu Pluggy (para seus bancos pessoais) ou uma aplicação que já possui.")}
            howToDo={
              <p>{translatePlanning(locale, "Clique em uma das duas opções abaixo para liberar o próximo passo. Na dúvida, escolha \"Meus próprios dados via Meu Pluggy\".")}</p>
            }
            whyItMatters={translatePlanning(locale, "Meu Pluggy é o espaço onde você autoriza seus bancos pessoais. Client ID e Client Secret são as chaves que ligam sua aplicação ao Mutano Contas — nunca são a senha do seu banco.")}
          />
          <div className="grid gap-2 sm:grid-cols-2">
            {localizedpaths(locale).map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={path === item.id}
                onClick={() => setPath(item.id)}
                className={`min-h-20 rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] ${path === item.id ? "border-[var(--acento)] bg-[var(--surface)]" : "border-[var(--line)] bg-[var(--surface)] hover:border-[var(--line-strong)]"}`}
              >
                <span className="block text-xs font-semibold text-[var(--text)]">{item.label}</span>
                <span className="mt-1 block text-xs leading-relaxed text-[var(--text-muted)]">{item.description}</span>
              </button>
            ))}
          </div>
          <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs leading-relaxed text-[var(--text)]">
            {translatePlanning(locale, "Atenção: contas novas em ambiente de teste só funcionam com bancos fictícios. Para bancos reais, use o Meu Pluggy ou uma aplicação liberada para uso real.")}
          </p>
        </div> : null}

        {step === 2 ? <div className="space-y-3">
          <h4 className="text-sm font-semibold text-[var(--text)]">{translatePlanning(locale, "2. Prepare seu acesso na Pluggy")}</h4>
          <StepGuidance
            locale={locale}
            whatToDo={
              selectedPath?.id === "personal"
                ? translatePlanning(locale, "Entre no Meu Pluggy e conecte seus bancos lá primeiro.")
                : selectedPath?.id === "existing_app"
                  ? translatePlanning(locale, "Entre no Dashboard da Pluggy e confira a aplicação que você já tem liberada.")
                  : translatePlanning(locale, "Volte ao passo 1 e escolha um caminho para ver o que fazer aqui.")
            }
            howToDo={
              selectedPath?.id === "personal" ? (
                <div className="space-y-2">
                  <ol className="list-decimal space-y-1 pl-5">
                    <li>{translatePlanning(locale, "Abra o Meu Pluggy em uma nova aba usando o botão abaixo.")}</li>
                    <li>{translatePlanning(locale, "Escolha seu banco e faça a autorização oficial dentro do ambiente do próprio banco.")}</li>
                    <li>{translatePlanning(locale, "Quando terminar, volte para esta página do Mutano Contas.")}</li>
                  </ol>
                  <a href={MEU_PLUGGY_URL} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-[var(--line)] bg-[var(--surface-2)] px-3 text-xs font-medium text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]">
                    {translatePlanning(locale, "Abrir Meu Pluggy")} <ExternalLink aria-hidden="true" className="size-3.5 text-[var(--text-brand)]" />
                  </a>
                </div>
              ) : selectedPath?.id === "existing_app" ? (
                <ol className="list-decimal space-y-1 pl-5">
                  <li>{translatePlanning(locale, "Abra o Dashboard Pluggy e clique na aplicação que já está liberada.")}</li>
                  <li>{translatePlanning(locale, "Confira se ela está liberada para bancos reais ou apenas em ambiente de teste.")}</li>
                  <li>{translatePlanning(locale, "Mantenha a aba aberta para copiar as chaves no próximo passo.")}</li>
                </ol>
              ) : (
                <p>{translatePlanning(locale, "Selecione uma opção no passo 1.")}</p>
              )
            }
            whyItMatters={translatePlanning(locale, "Deixar o Meu Pluggy (ou a aplicação) pronto antes garante que, quando você conectar aqui no Mutano Contas, os bancos já estejam autorizados e liberados.")}
          />
        </div> : null}

        {step === 3 ? <div className="space-y-3">
          <h4 className="text-sm font-semibold text-[var(--text)]">{translatePlanning(locale, "3. Copie o Client ID e gere o Client Secret")}</h4>
          <StepGuidance
            locale={locale}
            whatToDo={translatePlanning(locale, "Pegue o par de chaves (Client ID e Client Secret) da sua aplicação no Dashboard da Pluggy.")}
            howToDo={
              <ol className="list-decimal space-y-1 pl-5">
                <li>{translatePlanning(locale, "No Dashboard Pluggy, abra o menu Applications e clique na sua aplicação.")}</li>
                <li>{translatePlanning(locale, "Copie o Client ID (ele funciona como o identificador da sua aplicação).")}</li>
                <li>{translatePlanning(locale, "Clique para gerar o Client Secret (ele funciona como a senha da aplicação) e salve-o em um lugar seguro.")}</li>
              </ol>
            }
            whyItMatters={translatePlanning(locale, "Client ID e Client Secret são as chaves que dão permissão para o Mutano Contas conversar com a sua aplicação Pluggy. Sem esse par, a integração não funciona.")}
          />
          <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs leading-relaxed text-[var(--text)]">
            <ShieldAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-300" />
            <p>{localizedPLUGGY_SECURITY_NOTICE(locale)} {translatePlanning(locale, "Se você perder o Client Secret, pode gerar um novo no Dashboard — mas o antigo para de funcionar na hora.")}</p>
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
            whyItMatters={translatePlanning(locale, "Validar as chaves confirma que o Mutano Contas conseguiu se autenticar na sua aplicação Pluggy antes de tentar puxar qualquer dado bancário.")}
          />
          <p className="rounded-lg border border-[var(--line)] bg-[var(--surface)] p-3 text-xs text-[var(--text)]">
            {translatePlanning(locale, "Apareceu a mensagem \"Chaves não autorizadas\"? Confira se o Client ID e o Client Secret são da mesma aplicação e se não sobrou espaço ao colar.")}
          </p>
        </div> : null}

        {step === 5 ? <div className="space-y-3">
          <h4 className="text-sm font-semibold text-[var(--text)]">{translatePlanning(locale, "5. Conecte seus bancos pela janela de autorização do banco")}</h4>
          <StepGuidance
            locale={locale}
            whatToDo={translatePlanning(locale, "Use o botão de conectar banco aqui do Mutano Contas para abrir a janela de autorização do banco.")}
            howToDo={
              <ol className="list-decimal space-y-1 pl-5">
                <li>{translatePlanning(locale, "Clique no botão de conectar conta nesta página para abrir a janela de autorização do banco.")}</li>
                <li>{translatePlanning(locale, "Se você usa o caminho pessoal, escolha o conector MeuPluggy quando ele aparecer.")}</li>
                <li>{translatePlanning(locale, "Conclua a autorização dentro dessa janela até ver a confirmação de conexão autorizada.")}</li>
              </ol>
            }
            whyItMatters={translatePlanning(locale, "A janela de autorização do banco é a ponte oficial entre a Pluggy e o Mutano Contas. Conexões feitas apenas no tutorial do Dashboard da Pluggy não vêm para cá automaticamente — é essa janela que cria o vínculo.")}
          />
          <p className="rounded-lg border border-[var(--line)] bg-[var(--surface)] p-3 text-xs text-[var(--text)]">
            {translatePlanning(locale, "Ver \"Conexão autorizada\" significa que o banco liberou o acesso. No próximo passo você escolhe onde cada conta vai cair e sincroniza.")}
          </p>
        </div> : null}

        {step === 6 ? <div className="space-y-3">
          <h4 className="text-sm font-semibold text-[var(--text)]">{translatePlanning(locale, "6. Vincule as contas e sincronize seus dados")}</h4>
          <StepGuidance
            locale={locale}
            whatToDo={translatePlanning(locale, "Ligue cada conta do banco à conta certa no Mutano Contas e rode a primeira sincronização.")}
            howToDo={
              <ol className="list-decimal space-y-1 pl-5">
                <li>{translatePlanning(locale, "Selecione a conexão recém-criada e vincule cada conta bancária (corrente ou cartão) à conta correspondente do Mutano Contas.")}</li>
                <li>{translatePlanning(locale, "Clique em \"Sincronizar agora\" e aguarde a conclusão.")}</li>
                <li>{translatePlanning(locale, "Confira o status de cada conta. Se não houver movimentações recentes no banco, a leitura ainda assim estará certa.")}</li>
              </ol>
            }
            whyItMatters={translatePlanning(locale, "Vincular contas garante que compras no cartão, PIX e saldos entrem na conta correta do Mutano Contas sem misturar nada.")}
          />
          <ul className="list-disc space-y-1 pl-5 text-xs leading-relaxed text-[var(--text-muted)]">
            <li><strong>{translatePlanning(locale, "Chaves não autorizadas:")}</strong> {translatePlanning(locale, "confira se o Client ID e o Client Secret são da mesma aplicação.")}</li>
            <li><strong>{translatePlanning(locale, "Autorização pendente no banco:")}</strong> {translatePlanning(locale, "conclua a confirmação no app ou site oficial do banco.")}</li>
            <li><strong>{translatePlanning(locale, "Conexão expirada:")}</strong> {translatePlanning(locale, "abra a janela de autorização do banco novamente para renovar o acesso.")}</li>
            <li><strong>{translatePlanning(locale, "Instabilidade ou limite:")}</strong> {translatePlanning(locale, "aguarde alguns minutos antes de clicar em sincronizar de novo.")}</li>
          </ul>
          <p className="text-xs text-[var(--text-muted)]">{translatePlanning(locale, "Tudo pronto! Depois, revise suas categorias e orçamentos para organizar os lançamentos importados.")}</p>
        </div> : null}
      </div>

      <OnboardingMediaSlot key={media.src} src={media.src} alt={media.alt} caption={media.caption} />
      <OnboardingMediaSlot key={video.src} type="video" src={video.src} alt={video.alt} caption={video.caption} transcript={video.transcript} />

      <div className="flex items-center justify-between gap-2 border-t border-[var(--line)] pt-3">
        <button type="button" disabled={step === 1} onClick={() => setStep((value) => Math.max(1, value - 1))} className="inline-flex min-h-11 cursor-pointer items-center rounded-lg px-3 text-xs font-medium text-[var(--text-muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)] disabled:cursor-not-allowed disabled:opacity-50">{translatePlanning(locale, "Voltar")}</button>
        <button type="button" onClick={() => setStep((value) => Math.min(6, value + 1))} disabled={step === 6 || (step === 1 && !path)} className="inline-flex min-h-11 cursor-pointer items-center rounded-xl bg-[var(--acento)] px-4 text-xs font-semibold text-[var(--on-acento)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)] disabled:cursor-not-allowed disabled:opacity-50">{step === 6 ? translatePlanning(locale, "Assistente concluído") : translatePlanning(locale, "Próximo passo")}</button>
      </div>
    </section>
  );
}
