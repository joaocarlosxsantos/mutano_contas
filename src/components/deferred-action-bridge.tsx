"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Hint } from "@/components/ui/hint";
import { useLocale } from "@/lib/i18n/context";
import { getActivityDict } from "@/lib/i18n/dictionaries/activity";

type BridgeEvent =
  | { type: "committed" }
  | { type: "error"; message: string };

type BridgeListener = (event: BridgeEvent) => void;

const listeners = new Set<BridgeListener>();
let inFlightDeleteCount = 0;
let beforeUnloadAttached = false;

function handleBeforeUnload(event: BeforeUnloadEvent) {
  if (inFlightDeleteCount <= 0) return;
  event.preventDefault();
  event.returnValue = "";
}

function syncBeforeUnloadListener() {
  if (typeof window === "undefined") return;
  if (inFlightDeleteCount > 0 && !beforeUnloadAttached) {
    window.addEventListener("beforeunload", handleBeforeUnload);
    beforeUnloadAttached = true;
  } else if (inFlightDeleteCount <= 0 && beforeUnloadAttached) {
    window.removeEventListener("beforeunload", handleBeforeUnload);
    beforeUnloadAttached = false;
  }
}

export function getInFlightDeleteCount(): number {
  return inFlightDeleteCount;
}

export function trackInFlightDeletePromise<T>(promise: Promise<T>): Promise<T> {
  inFlightDeleteCount += 1;
  syncBeforeUnloadListener();
  return promise.finally(() => {
    inFlightDeleteCount = Math.max(0, inFlightDeleteCount - 1);
    syncBeforeUnloadListener();
  });
}

export function reportDeferredActionCommitted(): boolean {
  if (listeners.size === 0) return false;
  for (const listener of listeners) listener({ type: "committed" });
  return true;
}

export function reportDeferredActionError(message: string): boolean {
  if (listeners.size === 0) return false;
  for (const listener of listeners) listener({ type: "error", message });
  return true;
}

/**
 * Keeps deferred action feedback (error banner + router.refresh) alive across
 * SPA navigations when the originating list unmounts before a commit resolves.
 */
export function DeferredActionBridge() {
  const router = useRouter();
  const locale = useLocale();
  const dict = getActivityDict(locale);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    const listener: BridgeListener = (event) => {
      if (event.type === "error") {
        setErrorMessage(event.message);
      }
      router.refresh();
    };
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, [router]);

  if (!errorMessage) return null;

  return (
    <div role="alert" data-deferred-action-error="true" className="mb-4">
      <Hint tone="warn" className="flex items-center justify-between gap-2">
        <span>{errorMessage}</span>
        <button
          type="button"
          onClick={() => setErrorMessage(null)}
          className="ml-auto min-h-11 min-w-11 shrink-0 cursor-pointer text-xs font-medium hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)]"
        >
          {dict["Fechar"]}
        </button>
      </Hint>
    </div>
  );
}
