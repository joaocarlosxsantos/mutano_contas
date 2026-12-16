import { NotFoundView } from "@/components/not-found-view";
import { getLocale } from "@/lib/i18n/server";

export default async function AppNotFoundPage() {
  const locale = await getLocale();
  return <NotFoundView variant="app" locale={locale} />;
}
