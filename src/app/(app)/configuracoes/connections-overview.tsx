import { Check, ChevronRight, CircleDashed } from "lucide-react";
import { translatePlanning } from "@/lib/i18n/dictionaries/planning";
import type { Locale } from "@/lib/i18n/config";
import type { ConnectionId, connectionStatuses } from "./connections-status";

const COPY = {
  "open-finance": { title: "Open Finance (Pluggy)", text: "Importe contas, cartões e lançamentos do seu banco." },
  "apple-pay": { title: "Apple Pay", text: "Registre compras pelo Atalhos do iPhone." },
  telegram: { title: "Telegram", text: "Lance gastos e receba alertas pelo bot." },
  mcp: { title: "MCP / token externo", text: "Conecte assistentes de IA aos seus dados." },
} satisfies Record<ConnectionId, { title: string; text: string }>;

export function ConnectionsOverview({ items, locale }: { items: ReturnType<typeof connectionStatuses>; locale: Locale }) {
  return (
    <section aria-labelledby="connections-overview-title" className="space-y-3">
      <h2 id="connections-overview-title" className="text-base font-semibold text-[var(--text)]">
        {translatePlanning(locale, "Suas conexões")}
      </h2>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {items.map(({ id, state }) => (
          <li key={id} className="flex flex-col gap-2 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4">
            <h3 className="text-base font-semibold text-[var(--text)]">{translatePlanning(locale, COPY[id].title)}</h3>
            {state && (
              <p className={`inline-flex items-center gap-1.5 text-sm font-medium ${state === "active" ? "text-[var(--text-in)]" : "text-[var(--text-muted)]"}`}>
                {state === "active" ? <Check aria-hidden="true" className="size-4" /> : <CircleDashed aria-hidden="true" className="size-4" />}
                {translatePlanning(locale, state === "active" ? "Ativo" : "Pendente")}
              </p>
            )}
            <p className="text-sm leading-relaxed text-[var(--text-muted)]">{translatePlanning(locale, COPY[id].text)}</p>
            <a
              href={`#${id}`}
              aria-label={`${translatePlanning(locale, state === "pending" ? "Configurar" : "Ver conexão")}: ${translatePlanning(locale, COPY[id].title)}`}
              className="mt-auto inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg border border-[var(--line)] bg-[var(--surface-2)] px-3 text-sm font-medium text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--acento)]"
            >
              {translatePlanning(locale, state === "pending" ? "Configurar" : "Ver conexão")}
              <ChevronRight aria-hidden="true" className="size-4" />
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
