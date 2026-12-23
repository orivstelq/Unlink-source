// Existing installations only. The separate empty-database provisioning gate
// still requires the original, historically approved 68-migration release.
import "dotenv/config";
import { parseArgs } from "node:util";
import { createHash } from "node:crypto";
import { connectManagedOwner, managedConnection } from "./managed-database";
import { grantCommunityFunctions } from "./database-grants";
import { runManagedPrisma } from "./managed-prisma";
import { manifest, migrationCount, requireUpgradeBaseline, revision } from "./v2-manifest";

async function main() {
  const { values } = parseArgs({
    options: {
      target: { type: "string" },
      apply: { type: "boolean" },
      "dry-run": { type: "boolean" },
      confirm: { type: "string" },
    },
  });
  const project = process.env.UNLINKED_MANAGED_PROJECT_REF;
  if (
    !project ||
    values.target !== "managed" ||
    process.env.UNLINKED_DATABASE_TARGET !== "managed" ||
    process.env.UNLINKED_APPROVED_PROJECT !== project ||
    Boolean(values.apply) === Boolean(values["dry-run"])
  )
    throw Error();
  const expected = manifest();
  const connection = managedConnection();
  const db = await connectManagedOwner(connection);
  try {
    await db.query("SELECT pg_advisory_lock(441300,72)");
    const from = await migrationCount(db, true);
    const plan = {
      project,
      database: connection.database,
      from,
      revision,
      action: "schema-and-community-execute-grants",
    };
    const confirmation = createHash("sha256").update(JSON.stringify(plan)).digest("hex");
    console.log({
      database: connection.database,
      from,
      pending: expected.slice(from).map((m) => m.migration_name),
      confirmation,
    });
    if (!values.apply) return;
    requireUpgradeBaseline(from);
    if (values.confirm !== confirmation || process.env.UNLINKED_SCHEMA_APPROVED !== confirmation)
      throw Error();
    if (from < expected.length) await runManagedPrisma(connection, "deploy");
    await migrationCount(db);
    await runManagedPrisma(connection, "diff");
    await db.query("BEGIN");
    await grantCommunityFunctions(db, connection.database);
    await db.query("COMMIT");
    console.log("Schema and incremental grants verified. Publication is separate.");
  } finally {
    await db.end();
  }
}
main().catch(() => {
  console.error(
    "Upgrade stopped. Check target approval, TLS, migration history, schema drift and role grants before retrying.",
  );
  process.exitCode = 1;
});
