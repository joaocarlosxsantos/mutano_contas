"use client";

import { ArrowLeft } from "lucide-react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

export function NotFoundBackButton({
  label,
  fallbackHref = "/",
}: {
  label: string;
  fallbackHref?: string;
}) {
  const router = useRouter();

  function handleBack() {
    if (typeof window !== "undefined" && window.history.length <= 1) {
      router.push(fallbackHref);
      return;
    }
    router.back();
  }

  return (
    <Button
      type="button"
      variant="ghost"
      className="min-h-11 px-4"
      onClick={handleBack}
    >
      <ArrowLeft aria-hidden="true" className="size-4 shrink-0" />
      <span>{label}</span>
    </Button>
  );
}
