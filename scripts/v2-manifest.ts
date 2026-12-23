import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import type { Client } from "pg";
import { approvedManagedMigrations } from "./managed-database";

export const revision = "1db7c7f9bcd75594fdc86f351f82474600844114ff6340ed8f80b30f8f9f056a";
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
    expected.length !== 86 ||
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
  if (from !== 71) throw new Error("Expected the reviewed 71-migration baseline");
}
