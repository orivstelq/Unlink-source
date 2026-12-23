// These suites exercise the five-per-minute guard using more than a day's
// original posts. Run them with headroom, separately from the default quota test.
import "dotenv/config";
import { spawnSync } from "node:child_process";
import { Client } from "pg";
import { databaseName, databaseUrl } from "./database-env";
const suite = process.argv[2];
if (!["interviews", "auth-http", "structured-posts"].includes(suite)) throw Error("Unknown bulk test");
const db = new Client({ connectionString: databaseUrl("test", "owner") });
await db.connect();
try {
  const target = databaseName("test");
  const {
    rows: [check],
  } = await db.query("SELECT current_database()=$1 AND current_user=$2 AS valid", [
    target,
    target + "_owner",
  ]);
  if (!check.valid) throw Error("Expected test owner");
  const previous = (await db.query("SELECT daily_posts FROM identity.community_settings")).rows[0]
    .daily_posts;
  try {
    await db.query("UPDATE identity.community_settings SET daily_posts=100");
    const args = [
      ...(suite === "auth-http" ? [] : ["--conditions=react-server"]),
      "--import",
      "tsx",
      "--test",
      "--test-concurrency=1",
      "tests/" + suite + ".integration.ts",
    ];
    const result = spawnSync(process.execPath, args, { stdio: "inherit" });
    process.exitCode = result.status ?? 1;
  } finally {
    await db.query("UPDATE identity.community_settings SET daily_posts=$1", [previous]);
  }
} finally {
  await db.end();
}
