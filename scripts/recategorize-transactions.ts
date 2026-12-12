import { isNull } from "drizzle-orm";
import { db } from "@/db";
import { transactions } from "@/db/schema";
import { recategorizeUserTransactions } from "@/server/categorization/recategorize";

async function main() {
  const userArg = process.argv.find((arg) => arg.startsWith("--user-id="));
  const userId = userArg?.slice("--user-id=".length).trim();
  if (userArg && !userId) throw new Error("invalid_user_id");
  const dryRun = process.argv.includes("--dry-run");
  const userIds = userId ? [userId] : [...new Set((await db.select({ userId: transactions.userId }).from(transactions).where(isNull(transactions.categoryId))).map((row) => row.userId))];
  const summary = { scanned: 0, rulesBootstrapped: 0, updated: 0, byLayer: { user: 0, rule: 0, dictionary: 0, provider: 0, none: 0, transfers: 0, cardPaymentSuggestions: 0 } };
  for (const id of userIds) {
    const result = await recategorizeUserTransactions(db, id, { dryRun });
    summary.scanned += result.scanned;
    summary.rulesBootstrapped += result.rulesBootstrapped;
    summary.updated += result.updated;
    for (const key of Object.keys(summary.byLayer) as (keyof typeof summary.byLayer)[]) summary.byLayer[key] += result.byLayer[key];
  }
  process.stdout.write(`${JSON.stringify({ dryRun, users: userIds.length, ...summary })}\n`);
}

main().catch((error) => {
  process.stderr.write(`${JSON.stringify({ error: error instanceof Error ? error.name : "UnknownError" })}\n`);
  process.exitCode = 1;
});
