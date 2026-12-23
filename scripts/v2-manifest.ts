import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import type { Client } from "pg";
import { approvedManagedMigrations } from "./managed-database";

export const revision = "9e48b6e23f18f0dc561c0c5c46eb6f2e802d3faab03252e67641f413e03c6267";
export function manifest() {
  approvedManagedMigrations({ verifyHistoricalBaseline: true });
  const expected = readdirSync("prisma/migrations", { withFileTypes: true })
    .filter((f) => f.isDirectory())
    .map((f) => f.name)
    .sort()
    .map((migration_name) => ({
      migration_name,
      checksum: createHash("sha256")
        .update(readFileSync("prisma/migrations/" + migration_name + "/migration.sql"))
        .digest("hex"),
    }));
  if (
    expected.length !== 91 ||
    createHash("sha256").update(JSON.stringify(expected.slice(0,90))).digest("hex") !== "238352a16ac66e9c9db7ddb939086f1fe1f8509654f445f7b4df9fb1888685e2" ||
    createHash("sha256").update(JSON.stringify(expected.slice(0,89))).digest("hex") !== "5c92e9195bcb9bee0058309a70f7a273d629636a3922e77fffa6475df0df7cc6" ||
    createHash("sha256").update(JSON.stringify(expected.slice(0,88))).digest("hex") !== "4e92b79f5c250819ca9e13045716d40a86769f5435fba992abaf7f8aea168b1b" ||
    createHash("sha256").update(JSON.stringify(expected.slice(0,87))).digest("hex") !== "b5f8b3013964535f9a6446d65570747cb3df69a021bc4b4a5cb23732dffdc816" ||
    createHash("sha256").update(JSON.stringify(expected.slice(0,86))).digest("hex") !== "1db7c7f9bcd75594fdc86f351f82474600844114ff6340ed8f80b30f8f9f056a" ||
    createHash("sha256").update(JSON.stringify(expected.slice(0,85))).digest("hex") !== "ba4abcc84f48e5c0d251652609cf9f24e27d7ce088449a7921c6e5becf3a2f00" ||
    createHash("sha256").update(JSON.stringify(expected.slice(0,84))).digest("hex") !== "986b2f8dc1e86a0fab154779b7dd481d83d306b6e1f76d8c670898ea76e5f20d" ||
    createHash("sha256").update(JSON.stringify(expected.slice(0,83))).digest("hex") !== "bd5d5f0035534c8c09c27e657c0e7b637578a5ab99a5486058d2607d9cd9d377" ||
    createHash("sha256").update(JSON.stringify(expected.slice(0,82))).digest("hex") !== "baab2035f979a05f43f8c789822ece8340ab67b0d819a243cc67728acb806219" ||
    createHash("sha256").update(JSON.stringify(expected.slice(0,81))).digest("hex") !== "d91226744a49df9771873dfb57c5e0bf780e10fca98e6b6597e48e6bb621026e" ||
    createHash("sha256").update(JSON.stringify(expected.slice(0,78))).digest("hex") !== "b9ea00fc8873fb92ef7f3758e36d89d5ad4ef444f44c93334c6332dd226d1b46" ||
    createHash("sha256").update(JSON.stringify(expected.slice(0,76))).digest("hex") !== "2db919fcfa6bc61b0e6bf5d6610f78197bf5d75d80f7158596be6ee46f8d1860" ||
    createHash("sha256").update(JSON.stringify(expected)).digest("hex") !== revision
  )
    throw Error("Migration mismatch");
  return expected;
}
export async function migrationCount(db: Client, allowPending = false) {
  const expected = manifest();
  const { rows } = await db.query(
    "SELECT migration_name,checksum,finished_at,rolled_back_at FROM public._prisma_migrations ORDER BY migration_name",
  );
  if (
    rows.length < (allowPending ? 68 : expected.length) ||
    rows.length > expected.length ||
    rows.some(
      (r, i) =>
        !r.finished_at || r.rolled_back_at ||
        r.migration_name !== expected[i].migration_name ||
        r.checksum !== expected[i].checksum,
    )
  )
    throw Error("Migration mismatch");
  return rows.length;
}

// Release qualification covers one starting ledger. Even a clean intermediate
// prefix may be the result of an interrupted deploy and needs operator review.
export function requireUpgradeBaseline(from: number) {
  if (from !== 86) throw new Error("Expected the reviewed 86-migration baseline");
}
