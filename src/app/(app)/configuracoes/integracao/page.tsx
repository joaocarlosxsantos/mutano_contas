import type { Locale } from "@/lib/i18n/config";
import { translatePlanning } from "@/lib/i18n/dictionaries/planning";
import { getLocale } from "@/lib/i18n/server";
import { requireProfileRoute } from "@/server/usage-profile";
import { redirect } from "next/navigation";

function localizedmetadata(locale: Locale) { return { title: translatePlanning(locale, "Integração") }; }
export async function generateMetadata() { return localizedmetadata(await getLocale()); }

export default async function IntegrationPage() {
  await requireProfileRoute("/configuracoes/integracao");
  redirect("/configuracoes?secao=conexoes");
}
