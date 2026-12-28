"use client";

import { DEFAULT_LOCALE, getIntlLocale, type Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getComponentsTranslator } from "@/lib/i18n/dictionaries/components";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Bell } from "lucide-react";
import { Sheet, useSheetClose, type SheetCloseFn } from "./sheet";
import { Button } from "./ui/button";
import { notificationDestinationLabel, safeNotificationPath } from "./notification-links";

type Item = { id: string; title: string; body: string; actionUrl: string; critical: boolean; readAt: string | null; createdAt: string };
type Feed = { items: Item[]; unreadCount: number; hasMore: boolean; lastSyncedAt?: string | null };
export async function notificationRequest(url: string, body?: unknown, method = "POST", locale: Locale = DEFAULT_LOCALE) {
  const response = await fetch(url, body === undefined ? { cache: "no-store" } : { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
  const result = await response.json();
  if (!response.ok) throw new Error(getComponentsTranslator(locale)(result.error ?? "Não foi possível carregar. Tente novamente."));
  return result;
}
function changed() { window.dispatchEvent(new Event("notifications-changed")); }

export function navigateFromNotification(params: {
  item: Pick<Item, "id" | "actionUrl" | "readAt">;
  origin: string;
  closeSheet: SheetCloseFn;
  router: { push: (href: string) => void; replace: (href: string) => void };
  markRead?: (id: string) => void;
}) {
  const target = safeNotificationPath(params.item.actionUrl, params.origin);
  if (!params.item.readAt && params.markRead) {
    params.markRead(params.item.id);
  }
  const consumedHistory = params.closeSheet({ navigateBack: false });
  if (consumedHistory) {
    params.router.replace(target);
  } else {
    params.router.push(target);
  }
}
export function NotificationsFeed({ compact = false }: { compact?: boolean }) {
  const locale = useLocale();
  const t = getComponentsTranslator(locale);

  const router = useRouter(); const closeSheet = useSheetClose(); const [filter, setFilter] = useState("all"), [page, setPage] = useState(1);
  const [feed, setFeed] = useState<Feed | null>(null), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const reload = useCallback(async () => {
    try { setFeed(await notificationRequest(`/api/notifications?filter=${filter}&page=${page}`, undefined, "POST", locale)); setError(""); } catch (e) { setError((e as Error).message); }
  }, [filter, page, locale]);
  useEffect(() => { const start = setTimeout(() => void reload(), 0); const timer = setInterval(() => void reload(), 60000); return () => { clearTimeout(start); clearInterval(timer); }; }, [reload]);
  async function update(action: string, id?: string) {
    setBusy(true); setError("");
    try {
      await notificationRequest("/api/notifications", { action, ...(id ? { id } : {}) }, "POST", locale);
      changed();
      await reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function openNotification(item: Item) {
    if (!item.readAt) {
      setFeed((prev) =>
        prev
          ? {
              ...prev,
              unreadCount: Math.max(0, prev.unreadCount - 1),
              items: prev.items.map((entry) =>
                entry.id === item.id ? { ...entry, readAt: new Date().toISOString() } : entry,
              ),
            }
          : prev,
      );
    }
    navigateFromNotification({
      item,
      origin: window.location.origin,
      closeSheet,
      router,
      markRead: (id) => {
        void fetch("/api/notifications", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "read", id }),
          cache: "no-store",
          keepalive: true,
        })
          .then(() => changed())
          .catch(() => {});
      },
    });
  }
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center gap-2">
      {!compact && ([['all',t("Todas")],['unread',t("Não lidas")],['critical',t("Críticas")]] as const).map(([value,label]) => <Button key={value} size="sm" variant={filter===value ? "primary" : "soft"} aria-pressed={filter===value} onClick={() => { setFilter(value); setPage(1); }}>{label}</Button>)}
      <Button size="sm" variant="ghost" disabled={busy || !feed?.unreadCount} onClick={() => void update("read_all")} className="text-[var(--text-muted)] hover:text-[var(--text)]">{t("Marcar todas como lidas")}</Button>
    </div>
    {error && <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-[var(--text-out)]"><span>{t(error)}</span><Button size="sm" variant="outline" onClick={() => void reload()}>{t("Tentar novamente")}</Button></div>}
    {!feed && !error && (
      <div role="status" aria-busy="true" className="space-y-3">
        <span className="sr-only">{t("Carregando notificações…")}</span>
        {[0, 1, 2, 3].map((item) => (
          <div key={item} aria-hidden="true" className="space-y-2 rounded-xl border border-[var(--border)] p-3">
            <div className="loading-bone h-3.5 w-2/5 rounded-md" />
            <div className="loading-bone h-3 w-4/5 rounded-md" />
            <div className="loading-bone h-2.5 w-1/4 rounded-md" />
          </div>
        ))}
      </div>
    )}
    {feed?.items.length===0 && <div className="space-y-2 text-sm text-[var(--text-muted)]"><p>{t(filter === "unread" ? "Nenhum aviso não lido." : filter === "critical" ? "Nenhum aviso crítico." : "Nenhum aviso por aqui.")}</p><Link href="/notificacoes#preferencias" replace={compact} onClick={() => { closeSheet({ navigateBack: false }); }} className="inline-flex min-h-11 items-center underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)]">{t("Ver preferências de notificações")}</Link></div>}
    <ul className="divide-y divide-[var(--border)]">{feed?.items.slice(0,compact?10:20).map(item => <li key={item.id} className="flex items-start gap-2 py-3">
      <button type="button" disabled={busy} onClick={() => openNotification(item)} className="min-h-11 min-w-0 flex-1 cursor-pointer rounded-lg px-1 text-left transition-colors hover:bg-[var(--surface-2)] active:bg-[var(--surface-3)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)] disabled:cursor-not-allowed disabled:opacity-50">
        <span className="flex items-center gap-2 font-medium">{!item.readAt && <span aria-label={t("Não lida")} className="size-2 shrink-0 rounded-full bg-[var(--acento)]" />}{item.critical ? t("Atenção") : item.title}</span>
        <span className="mt-1 block whitespace-pre-line break-words text-sm text-[var(--text-muted)]">{item.body}</span>
        <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <time className="text-[var(--text-muted)]" dateTime={item.createdAt}>{new Intl.DateTimeFormat(getIntlLocale(locale),{timeZone:"America/Sao_Paulo",dateStyle:"short",timeStyle:"short"}).format(new Date(item.createdAt))}</time>
          <span className="inline-flex items-center gap-1 font-medium text-[var(--text-brand)]">
            {t(notificationDestinationLabel(item.actionUrl))}
            <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </span>
        </span>
      </button>
      <Button size="sm" variant="ghost" disabled={busy} aria-label={t("Dispensar notificação")} onClick={() => void update("archive",item.id)} className="shrink-0 text-[var(--text-muted)] hover:text-[var(--text)]">{t("Dispensar")}</Button>
    </li>)}</ul>
    {!compact && feed && <div className="flex items-center justify-between gap-3"><Button size="sm" variant="soft" disabled={page===1} onClick={() => setPage(p=>p-1)}>{t("Anterior")}</Button><span className="text-sm" aria-live="polite">{t("Página")} {page}</span><Button size="sm" variant="soft" disabled={!feed.hasMore} onClick={() => setPage(p=>p+1)}>{t("Próxima")}</Button></div>}
    {compact && <Link href="/notificacoes" replace={compact} onClick={() => { closeSheet({ navigateBack: false }); }} className="inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-[var(--line)] px-4 text-sm font-medium transition-colors hover:bg-[var(--surface-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)] active:bg-[var(--surface-3)]">{t("Ver todas e configurar notificações")}</Link>}
  </div>;
}
export function NotificationBell({ mobileOnly = false }: { mobileOnly?: boolean }) {
  const locale = useLocale();
  const t = getComponentsTranslator(locale);

  const [count,setCount]=useState(0),[open,setOpen]=useState(false);
  useEffect(()=>{ let active=true; const refresh=()=>notificationRequest("/api/notifications").then((data:Feed)=>{if(!active)return;setCount(data.unreadCount);if(data.lastSyncedAt){window.dispatchEvent(new CustomEvent("open-finance-sync-seen",{detail:{lastSyncedAt:data.lastSyncedAt}}));}}).catch(()=>{});
    const onVisibility=()=>{if(document.visibilityState==="visible")void refresh();};
    void refresh();const timer=setInterval(()=>void refresh(),60000);window.addEventListener("notifications-changed",refresh);document.addEventListener("visibilitychange",onVisibility);
    return()=>{active=false;clearInterval(timer);window.removeEventListener("notifications-changed",refresh);document.removeEventListener("visibilitychange",onVisibility);};},[]);
  return <><button type="button" onClick={()=>setOpen(true)} aria-haspopup="dialog" aria-expanded={open} aria-label={count ? t("Notificações, {count} não lidas", { count }) : t("Notificações")} className={`relative flex size-11 cursor-pointer items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)] ${mobileOnly ? "lg:hidden" : "hidden lg:flex"}`}>
    <Bell aria-hidden="true" className="size-5"/>{count>0&&<span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-[var(--acento)] px-1 text-center text-xs text-[var(--on-acento)]">{count>9?"9+":count}</span>}
  </button>{open&&<Sheet title={t("Notificações")} onClose={()=>setOpen(false)}><NotificationsFeed compact/></Sheet>}</>;
}
