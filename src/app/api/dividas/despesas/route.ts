import { and, desc, eq, gte, lt } from "drizzle-orm";
import { db } from "@/db";
import { accounts, categories, transactions } from "@/db/schema";
import { auth } from "@/lib/auth";
import { monthLabel, monthRange, monthRefFromParam, monthRefToParam } from "@/lib/dates";
import { getLocale } from "@/lib/i18n/server";
import { translateServer } from "@/lib/i18n/dictionaries/server";

export async function GET(request: Request) {
  const locale = await getLocale().catch(() => "pt-BR" as const);
  try {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: translateServer(locale, "Não autenticado.") }, { status: 401 });
    const raw = new URL(request.url).searchParams.get("m");
    const ref = monthRefFromParam(raw);
    if (raw !== null && (monthRefToParam(ref) !== raw || ref.year < 1000 || ref.year > 9999)) return Response.json({ error: translateServer(locale, "Mês inválido.") }, { status: 400 });
    const { start, end } = monthRange(ref);
    const expenses = await db.select({ id: transactions.id, description: transactions.description, amountCents: transactions.amountCents, date: transactions.date, accountName: accounts.name, categoryName: categories.name })
      .from(transactions)
      .leftJoin(accounts, and(eq(transactions.accountId, accounts.id), eq(accounts.userId, session.user.id)))
      .leftJoin(categories, and(eq(transactions.categoryId, categories.id), eq(categories.userId, session.user.id)))
      .where(and(eq(transactions.userId, session.user.id), eq(transactions.kind, "EXPENSE"), eq(transactions.isTransfer, false), gte(transactions.date, start), lt(transactions.date, end)))
      .orderBy(desc(transactions.date), desc(transactions.id)).limit(500);
    return Response.json({ month: monthRefToParam(ref), label: monthLabel(ref, locale), expenses }, { headers: { "Cache-Control": "private, no-store", Vary: "Cookie", "X-Content-Type-Options": "nosniff" } });
  } catch (err) {
    console.error("GET /api/dividas/despesas error:", err);
    const code = (err as { code?: string } | null)?.code;
    const status = code === "ECONNREFUSED" || code === "ETIMEDOUT" || code === "57P01" ? 503 : 500;
    return Response.json(
      { error: translateServer(locale, "Não foi possível carregar as despesas.") },
      { status, headers: { "Cache-Control": "private, no-store", Vary: "Cookie", "X-Content-Type-Options": "nosniff" } },
    );
  }
}
