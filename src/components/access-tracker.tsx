"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

/**
 * Envia telemetria leve de navegação por rota sem bloquear a renderização.
 */
export function AccessTracker() {
  const pathname = usePathname();
  const lastTrackedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!pathname || pathname.startsWith("/dashadmin")) return;
    if (lastTrackedRef.current === pathname) return;
    lastTrackedRef.current = pathname;

    void fetch("/api/metrics/hit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: pathname }),
      keepalive: true,
    }).catch(() => {
      // Ignora erros de rede silenciosamente.
    });
  }, [pathname]);

  return null;
}
