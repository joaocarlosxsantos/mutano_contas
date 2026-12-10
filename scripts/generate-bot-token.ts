import { createExternalApiToken } from "../src/server/external-api/auth";

function parseArg(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  if (index === -1) return undefined;
  return process.argv[index + 1];
}

function main() {
  const userId = parseArg("--user-id") ?? process.env.EXTERNAL_API_USER_ID;
  if (!userId) {
    console.error("Uso: npx tsx scripts/generate-bot-token.ts --user-id <USER_ID> [--expires-days <DIAS>]");
    process.exit(1);
  }

  const expiresDaysRaw = parseArg("--expires-days");
  const expiresDays = expiresDaysRaw ? Number(expiresDaysRaw) : undefined;
  if (expiresDaysRaw && (!Number.isFinite(expiresDays) || (expiresDays ?? 0) <= 0)) {
    console.error("--expires-days deve ser um número positivo.");
    process.exit(1);
  }

  const token = createExternalApiToken(userId, {
    ...(expiresDays ? { expiresInSeconds: Math.round(expiresDays * 86_400) } : {}),
  });

  console.log(token);
}

main();
