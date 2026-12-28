"use client";

import { translatePlanning } from "@/lib/i18n/dictionaries/planning";
import { useLocale } from "@/lib/i18n/context";
import { useState, useTransition } from "react";
import { LifeBuoy } from "lucide-react";
import { upsertEmergencyGoal, contributeToGoal } from "@/server/actions/goals";
import { MobileDisclosure } from "@/components/ui/mobile-disclosure";
import { Money } from "@/components/ui/money";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/ui/hint";
import { MoneyInput, Select } from "@/components/ui/field";
import { formatCents } from "@/lib/money";
import { monthsToTarget, monthsOfRunway } from "@/lib/finance";
import { GoalRecurringControl, type PlainGoalRecurringRule } from "./goal-recurring-control";
import { GoalOriginBadge, GoalOriginEditor, type OriginAccount } from "./goal-origin-control";

export function EmergencyPanel({
  target,
  saved,
  months,
  costBase,
  usingRealCost,
  goalId,
  accountId = null,
  accounts = [],
  monthlyCapacity,
  recurringRule,
}: {
  target: number;
  saved: number;
  months: number;
  costBase: number;
  usingRealCost: boolean;
  goalId: string | null;
  accountId?: string | null;
  accounts?: OriginAccount[];
  monthlyCapacity: number;
  recurringRule?: PlainGoalRecurringRule | null;
}) {
  const locale = useLocale();
  const [pending, start] = useTransition();
  const serverAccountId = accountId ?? "";
  const [selectedAccountId, setSelectedAccountId] = useState(serverAccountId);
  const [syncedAccountId, setSyncedAccountId] = useState(serverAccountId);
  const [originOpen, setOriginOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (serverAccountId !== syncedAccountId) {
    setSyncedAccountId(serverAccountId);
    setSelectedAccountId(serverAccountId);
  }
  const missing = Math.max(0, target - saved);
  const runway = monthsOfRunway(saved, costBase);
  const eta = monthsToTarget(saved, monthlyCapacity, 0, target);
  const done = target > 0 && saved >= target;
  const linkedAccount = accountId ? accounts.find((a) => a.id === accountId) : undefined;
  const transferAccounts =
    linkedAccount?.financeMode === "manual"
      ? accounts.filter((a) => a.id !== linkedAccount.id && a.financeMode === "manual" && a.type !== "CREDIT_CARD")
      : [];

  return (
    <Card className="min-w-0">
      <div className="mb-3 flex sm:mb-5 items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[var(--color-save-soft)] text-[var(--color-save)]">
          <LifeBuoy className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[0.9375rem] font-semibold tracking-tight">{translatePlanning(locale, "Reserva de emergência")}</h2>
            {goalId ? <GoalOriginBadge accountId={accountId} accounts={accounts} /> : null}
          </div>
          <p className="muted mt-0.5 text-[0.8125rem] leading-snug">
            {months} {translatePlanning(locale, "meses de custo de vida (")}{formatCents(costBase, locale)}{translatePlanning(locale, "/mês")} {usingRealCost ? translatePlanning(locale, ", média real dos seus gastos") : translatePlanning(locale, ", estimado a partir da renda")}).
          </p>
        </div>
      </div>

      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <Money cents={saved} size="hero" />
        <span className="muted tnum text-[0.875rem]">{translatePlanning(locale, "meta:")} {formatCents(target, locale)}</span>
      </div>
      <Progress
        label={translatePlanning(locale, "Progresso da reserva de emergência")}
        value={target ? (saved / target) * 100 : 0}
        color="var(--color-save)"
        height={6}
      />

      <div className="mt-3"><MobileDisclosure label={translatePlanning(locale, "Detalhes e aportes da reserva")}>
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Metric label={translatePlanning(locale, "Falta guardar")} value={formatCents(missing, locale)} />
        <Metric label={translatePlanning(locale, "Meses cobertos hoje")} value={`${runway} de ${months}`} />
        <Metric
          label={translatePlanning(locale, "Previsão no ritmo atual")}
          value={done ? translatePlanning(locale, "Concluída") : eta === null ? "—" : `${eta} ${eta === 1 ? translatePlanning(locale, "mês") : translatePlanning(locale, "meses")}`}
        />
      </div>

      {goalId ? (
        <>
          <form
            className="mt-5 flex flex-wrap items-end gap-2"
            action={(formData) => {
              setError(null);
              start(async () => {
                try {
                  const res = await contributeToGoal(goalId, formData);
                  if (res?.error) setError(res.error);
                } catch {
                  setError(translatePlanning(locale, "Não foi possível concluir. Tente novamente."));
                }
              });
            }}
          >
            <div className="min-w-40 flex-1">
              <label className="mb-1.5 block text-[0.8125rem] font-medium">{translatePlanning(locale, "Registrar aporte")}</label>
              <MoneyInput className="min-h-12 min-w-0 max-w-full text-base!" name="amount" inputMode="decimal" placeholder={translatePlanning(locale, "0,00")} required />
            </div>
            {transferAccounts.length > 0 ? (
              <div className="min-w-48 flex-1">
                <label className="mb-1.5 block text-[0.8125rem] font-medium" htmlFor={`emergency-source-${goalId}`}>
                  {translatePlanning(locale, "Transferir da conta (opcional)")}
                </label>
                <Select id={`emergency-source-${goalId}`} className="min-h-12 min-w-0 max-w-full text-base!" name="sourceAccountId" defaultValue="">
                  <option value="">{translatePlanning(locale, "Não transferir (apenas registrar na meta)")}</option>
                  {transferAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({translatePlanning(locale, a.type)})
                    </option>
                  ))}
                </Select>
              </div>
            ) : null}
            <Button className="min-h-11 min-w-11" type="submit" name="mode" value="add" disabled={pending}>
              {pending ? translatePlanning(locale, "Salvando...") : translatePlanning(locale, "Guardar")} </Button>
            <Button className="min-h-11 min-w-11"
              type="submit"
              name="mode"
              value="withdraw"
              variant="outline"
              disabled={pending}
              formNoValidate={false}
              title={translatePlanning(locale, "Registrar um resgate da reserva")}
            >
              {translatePlanning(locale, "Resgatar")} </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-h-11 min-w-11"
              onClick={() => setOriginOpen((v) => !v)}
            >
              {originOpen ? translatePlanning(locale, "Fechar") : translatePlanning(locale, "Alterar origem")}
            </Button>
          </form>
          {error ? (
            <div className="mt-2" role="alert">
              <Hint tone="warn">{error}</Hint>
            </div>
          ) : null}

          <GoalOriginEditor
            goalId={goalId}
            accountId={accountId}
            accounts={accounts}
            open={originOpen}
            onClose={() => setOriginOpen(false)}
          />
        </>
      ) : (
        <div className="mt-5 space-y-3">
          <div>
            <label className="mb-1.5 block text-[0.8125rem] font-medium" htmlFor="emergency-origin-select">
              {translatePlanning(locale, "Origem do valor")}
            </label>
            <Select
              id="emergency-origin-select"
              className="min-h-12 min-w-0 max-w-full text-base!"
              value={selectedAccountId}
              disabled={pending}
              onChange={(e) => setSelectedAccountId(e.target.value)}
            >
              <option value="">{translatePlanning(locale, "Origem externa (fora das contas)")}</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({translatePlanning(locale, a.type)})
                </option>
              ))}
            </Select>
          </div>
          <Button className="min-h-11 min-w-11"
            disabled={pending || target <= 0}
            onClick={() => {
              setError(null);
              start(async () => {
                try {
                  const res = await upsertEmergencyGoal(target, selectedAccountId || null);
                  if (res.error) setError(res.error);
                } catch {
                  setError(translatePlanning(locale, "Não foi possível concluir. Tente novamente."));
                }
              });
            }}
          >
            {pending ? translatePlanning(locale, "Criando...") : translatePlanning(locale, "Criar minha reserva de emergência")}
          </Button>
          {error ? (
            <div role="alert">
              <Hint tone="warn">{error}</Hint>
            </div>
          ) : null}
          {target <= 0 ? (
            <p className="muted mt-2 text-xs">
              {translatePlanning(locale, "Informe sua renda em Configurações para o sistema calcular a meta.")} </p>
          ) : null}
        </div>
      )}

      {goalId ? (
        <GoalRecurringControl
          goalId={goalId}
          rule={recurringRule ?? null}
          linkedAccountMode={linkedAccount?.financeMode ?? null}
        />
      ) : null}

      <div className="mt-5">
        <Hint tone={done ? "good" : "tip"}>
          {done ? (
            <>
              {translatePlanning(locale, "Reserva completa. Mantenha o dinheiro em algo com")} <strong>{translatePlanning(locale, "liquidez diária")}</strong> {translatePlanning(locale, "e direcione os próximos aportes para objetivos de prazo maior.")} </>
          ) : (
            <>
              {translatePlanning(locale, "Reserva de emergência não é investimento: o objetivo é estar disponível")}{" "}
              <strong>{translatePlanning(locale, "no dia em que der problema")}</strong>{translatePlanning(locale, ". Prefira Tesouro Selic ou CDB de liquidez diária — nunca ações ou fundos com carência.")} </>
          )}
        </Hint>
      </div>
      </MobileDisclosure></div>
    </Card>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border p-3.5">
      <p className="muted text-xs">{label}</p>
      <p className="tnum break-all mt-0.5 text-[0.9375rem] font-semibold">{value}</p>
    </div>
  );
}
