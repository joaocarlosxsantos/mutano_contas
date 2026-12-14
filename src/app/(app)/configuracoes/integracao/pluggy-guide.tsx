"use client";

import type { Locale } from "@/lib/i18n/config";
import { translatePlanning } from "@/lib/i18n/dictionaries/planning";
import { useLocale } from "@/lib/i18n/context";
import { useState, type ReactNode } from "react";
import { ExternalLink, ShieldAlert } from "lucide-react";
import { OnboardingMediaSlot } from "@/components/onboarding/media-slot";

export const PLUGGY_DASHBOARD_URL = "https://dashboard.pluggy.ai";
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
    { src: "/onboarding/02-meu-pluggy.webp", alt: translatePlanning(locale, "Captura demonstrativa do Meu Pluggy com dados fictícios, destacando a conexão de um banco."), caption: translatePlanning(locale, "Captura 02 · Meu Pluggy. O espaço será preenchido pelo responsável pelo produto.") },
    { src: "/onboarding/03-aplicacoes.webp", alt: translatePlanning(locale, "Captura demonstrativa do Dashboard Pluggy, com aplicação e Client ID fictícios."), caption: translatePlanning(locale, "Captura 03 · Aplicações. Ocultar dados pessoais antes de publicar.") },
    { src: "/onboarding/04-secret.webp", alt: translatePlanning(locale, "Captura demonstrativa da geração de Client Secret, com o valor coberto por máscara permanente."), caption: translatePlanning(locale, "Captura 04 · Secret sempre mascarado, inclusive no arquivo final.") },
    { src: "/onboarding/08-colar-validar.webp", alt: translatePlanning(locale, "Captura demonstrativa dos campos de credenciais Mutano com valores fictícios e secret mascarado."), caption: translatePlanning(locale, "Captura 08 · Validar credenciais no Mutano.") },
    { src: "/onboarding/06-demo.webp", alt: translatePlanning(locale, "Captura demonstrativa da escolha do MeuPluggy no fluxo de conexão, sem dados reais."), caption: translatePlanning(locale, "Captura 06 · Escolha do conector no fluxo oficial.") },
    { src: "/onboarding/09-sync.webp", alt: translatePlanning(locale, "Captura demonstrativa do estado de sincronização e seu resultado, sem dados financeiros reais."), caption: translatePlanning(locale, "Captura 09 · Resultado da sincronização, inclusive quando não há movimentações.") },
  ];
}

function localizedstepVideos(locale: Locale) {
  return [
    {
      src: "/onboarding/v1-caminho-pluggy.mp4",
      alt: translatePlanning(locale, "Vídeo demonstrativo mostrando a escolha entre Meu Pluggy (uso pessoal) e aplicação já habilitada."),
      caption: translatePlanning(locale, "Vídeo V1 · Escolha do caminho (20–40s). Reprodução sob demanda."),
    },
    {
      src: "/onboarding/v2-meu-pluggy.mp4",
      alt: translatePlanning(locale, "Vídeo demonstrativo com legendas e transcrição: preparar o acesso ao Meu Pluggy sem exibir autenticação bancária."),
      caption: translatePlanning(locale, "Vídeo V2 · Meu Pluggy. Reprodução sob demanda; publicar com legendas e transcrição."),
    },
    {
      src: "/onboarding/v3-aplicacao-chaves.mp4",
      alt: translatePlanning(locale, "Vídeo demonstrativo mostrando onde encontrar o Client ID e gerar o Client Secret com o segredo mascarado."),
      caption: translatePlanning(locale, "Vídeo V3 · Client ID e Client Secret (20–40s). Reprodução sob demanda."),
    },
    {
      src: "/onboarding/v4-colar-validar.mp4",
      alt: translatePlanning(locale, "Vídeo demonstrativo mostrando como colar o Client ID e o Client Secret no Mutano Contas e validar."),
      caption: translatePlanning(locale, "Vídeo V4 · Colar e validar chaves (20–40s). Reprodução sob demanda."),
    },
    {
      src: "/onboarding/v5-widget-conectar.mp4",
      alt: translatePlanning(locale, "Vídeo demonstrativo mostrando a abertura do Widget no Mutano Contas para autorizar a conexão com o banco."),
      caption: translatePlanning(locale, "Vídeo V5 · Conectar pelo Widget (20–40s). Reprodução sob demanda."),
    },
    {
      src: "/onboarding/v6-sincronizar.mp4",
      alt: translatePlanning(locale, "Vídeo demonstrativo mostrando como vincular contas do banco às contas do Mutano Contas e sincronizar."),
      caption: translatePlanning(locale, "Vídeo V6 · Vincular contas e sincronizar (20–40s). Reprodução sob demanda."),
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
            {translatePlanning(locale, "Atenção: contas novas em modo de teste (Sandbox) só funcionam com bancos fictícios. Para bancos reais, use o Meu Pluggy ou uma aplicação liberada para produção.")}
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
                <ol className="list-decimal space-y-1 pl-5">
                  <li>{translatePlanning(locale, "Abra o Meu Pluggy em uma nova aba do navegador.")}</li>
                  <li>{translatePlanning(locale, "Escolha seu banco e faça a autorização oficial dentro do ambiente do próprio banco.")}</li>
                  <li>{translatePlanning(locale, "Quando terminar, volte para esta página do Mutano Contas.")}</li>
                </ol>
              ) : selectedPath?.id === "existing_app" ? (
                <ol className="list-decimal space-y-1 pl-5">
                  <li>{translatePlanning(locale, "Abra o Dashboard Pluggy e clique na aplicação que já está liberada.")}</li>
                  <li>{translatePlanning(locale, "Confira se ela está em produção (bancos reais) ou teste (Sandbox).")}</li>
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
                <li>{translatePlanning(locale, "Cole somente os códigos, sem aspas, espaços extras ou textos como CLIENT_SECRET=.")}</li>
                <li>{translatePlanning(locale, "Clique para salvar e validar. Por segurança, o Client Secret não aparece de novo depois de salvo.")}</li>
              </ol>
            }
            whyItMatters={translatePlanning(locale, "Validar as chaves confirma que o Mutano Contas conseguiu se autenticar na sua aplicação Pluggy antes de tentar puxar qualquer dado bancário.")}
          />
          <p className="rounded-lg border border-[var(--line)] bg-[var(--surface)] p-3 text-xs text-[var(--text)]">
            {translatePlanning(locale, "Deu erro CLIENT_KEYS_UNAUTHORIZED? Confira se o Client ID e o Client Secret são da mesma aplicação e se não sobrou espaço ao colar.")}
          </p>
        </div> : null}

        {step === 5 ? <div className="space-y-3">
          <h4 className="text-sm font-semibold text-[var(--text)]">{translatePlanning(locale, "5. Conecte seus bancos pelo Widget do Mutano")}</h4>
          <StepGuidance
            locale={locale}
            whatToDo={translatePlanning(locale, "Use o botão de conectar banco aqui do Mutano Contas para abrir o Widget da Pluggy.")}
            howToDo={
              <ol className="list-decimal space-y-1 pl-5">
                <li>{translatePlanning(locale, "Clique no botão de conectar conta nesta página para abrir o Widget (janela segura da Pluggy).")}</li>
                <li>{translatePlanning(locale, "Se você usa o caminho pessoal, escolha o conector MeuPluggy quando ele aparecer.")}</li>
                <li>{translatePlanning(locale, "Conclua a autorização dentro do Widget até ver a confirmação de conexão autorizada.")}</li>
              </ol>
            }
            whyItMatters={translatePlanning(locale, "O Widget é a ponte oficial entre a Pluggy e o Mutano Contas. Conexões feitas apenas no tutorial do Dashboard da Pluggy não vêm para cá automaticamente — é o Widget que cria o vínculo.")}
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
            <li><strong>{translatePlanning(locale, "Chaves recusadas:")}</strong> {translatePlanning(locale, "confira se o Client ID e o Client Secret são da mesma aplicação.")}</li>
            <li><strong>{translatePlanning(locale, "Autorização pendente no banco:")}</strong> {translatePlanning(locale, "conclua a confirmação no app ou site oficial do banco.")}</li>
            <li><strong>{translatePlanning(locale, "Conexão expirada:")}</strong> {translatePlanning(locale, "abra o Widget novamente para renovar a autorização.")}</li>
            <li><strong>{translatePlanning(locale, "Instabilidade ou limite:")}</strong> {translatePlanning(locale, "aguarde alguns minutos antes de clicar em sincronizar de novo.")}</li>
          </ul>
          <p className="text-xs text-[var(--text-muted)]">{translatePlanning(locale, "Tudo pronto! Depois, revise suas categorias e orçamentos para organizar os lançamentos importados.")}</p>
        </div> : null}
      </div>

      <OnboardingMediaSlot key={media.src} src={media.src} alt={media.alt} caption={media.caption} />
      <OnboardingMediaSlot key={video.src} type="video" src={video.src} alt={video.alt} caption={video.caption} />

      <div className="flex items-center justify-between gap-2 border-t border-[var(--line)] pt-3">
        <button type="button" disabled={step === 1} onClick={() => setStep((value) => Math.max(1, value - 1))} className="inline-flex min-h-11 items-center rounded-lg px-3 text-xs font-medium text-[var(--text-muted)] disabled:opacity-50">{translatePlanning(locale, "Voltar")}</button>
        <button type="button" onClick={() => setStep((value) => Math.min(6, value + 1))} disabled={step === 6 || (step === 1 && !path)} className="inline-flex min-h-11 items-center rounded-xl bg-[var(--acento)] px-4 text-xs font-semibold text-[var(--on-acento)] disabled:opacity-50">{step === 6 ? translatePlanning(locale, "Assistente concluído") : translatePlanning(locale, "Próximo passo")}</button>
      </div>
    </section>
  );
}
