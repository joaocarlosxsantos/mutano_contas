import { getLocale } from "@/lib/i18n/server";
import { getTranslator } from "@/lib/i18n/dictionaries";
import { UsageProfileProvider } from "@/components/usage-profile";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { NotificationBell } from "@/components/notification-center";
import { PrivacyToggle, PrivacyValuesProvider } from "@/components/privacy-values";
import { SiteChat } from "@/components/site-chat";
import { Sidebar } from "@/components/sidebar";
import { ConfirmProvider } from "@/components/ui/confirm-dialog";
import { getAccounts, getCategories } from "@/server/queries";
import { touchUserLastAccess } from "@/server/user-activity";
import { SectionTour } from "@/components/onboarding/section-tour";
import type { Viewport } from "next";

export const viewport: Viewport = { viewportFit: "cover", interactiveWidget: "resizes-content" };

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const t = getTranslator(await getLocale());

  const session = await auth();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) redirect("/login");

  const [user] = await db
    .select({
      name: users.name,
      usageProfile: users.usageProfile,
      onboardedAt: users.onboardedAt,
      lastLoginAt: users.lastLoginAt,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  // Sessão apontando para usuário inexistente: limpa o cookie antes de sair,
  // senão o login devolve para cá e vira laço.
  if (!user) redirect("/sessao-invalida");
  if (!user.onboardedAt) redirect("/onboarding");

  const [accounts, categories] = await Promise.all([
    getAccounts(userId),
    getCategories(userId),
    touchUserLastAccess(userId, { lastKnownAt: user.lastLoginAt }),
  ]);

  return (
    <UsageProfileProvider profile={user.usageProfile}><ConfirmProvider><PrivacyValuesProvider>
      <div className="flex min-h-screen flex-col lg:flex-row">
        <a href="#conteudo" className="skip-link">
          {t("Pular para o conteúdo")}</a>
        <Sidebar userName={user.name}
          accounts={accounts.filter((account) => account.financeMode === "manual").map(({ id, name }) => ({ id, name }))}
          categories={categories.map(({ id, name, kind, nature, color, keywords }) => ({ id, name, kind, nature, color, keywords }))} />
        <div className="min-w-0 flex-1">
          <div className="mx-auto flex max-w-[1280px] items-center justify-end gap-2 px-4 pt-3 md:px-6 xl:px-8">
            <PrivacyToggle />
            <NotificationBell />
          </div>
          <main id="conteudo" className="mx-auto min-w-0 max-w-[1280px] px-4 py-6 pb-[calc(6rem+env(safe-area-inset-bottom))] md:px-6 lg:py-10 xl:px-8">
            <SectionTour userId={userId} />
            {children}
            <div aria-hidden="true" className="h-16" />
          </main>
        </div>
      </div>
      <SiteChat key={userId} />
    </PrivacyValuesProvider></ConfirmProvider></UsageProfileProvider>
  );
}
