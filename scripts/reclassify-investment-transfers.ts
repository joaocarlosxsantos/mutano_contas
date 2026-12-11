import { reclassifyInvestmentTransfers } from "@/server/categorization/reclassify-investments";

async function main() {
  const result = await reclassifyInvestmentTransfers();
  console.info(JSON.stringify({ scanned: result.scanned, updated: result.updated }));
}

main().catch((error) => {
  console.error("Failed to reclassify investment transfers", {
    errorName: error instanceof Error ? error.name : "UnknownError",
  });
  process.exitCode = 1;
});
