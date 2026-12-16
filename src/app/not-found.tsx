import { NotFoundView } from "@/components/not-found-view";
import { getLocale } from "@/lib/i18n/server";

export default async function GlobalNotFoundPage() {
  const locale = await getLocale();
  return <NotFoundView variant="global" locale={locale} />;
}
