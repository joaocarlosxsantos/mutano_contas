import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Admin — Mutano Contas",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default function DashAdminLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-[var(--bg)] text-[var(--text)]">
      {children}
    </div>
  );
}
