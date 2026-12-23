import "dotenv/config";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { Client } from "pg";
import { databaseUrl } from "./database-env";
import { migrationCount } from "./v2-manifest";
import { catalog } from "./community-catalog";

const predecessor = "d225dbce0f8090cd590158a8fa5dc364db39d28f4287eede0d33fafded39bbbf";
const data = catalog();
const snapshot = readFileSync("data/community/before-234.json", "utf8");
if (
  createHash("sha256").update(snapshot).digest("hex") !==
  "fefcf70712966717bc6af61990f5e3a94dd6a93da707ca2e6e307a9ef73a3c87"
)
  throw Error("Unexpected restore manifest");
const before: Record<string, Record<string, unknown>> = JSON.parse(snapshot);
const records = [
  ...data.clubs.map((c) => ({
    key: "club/" + c.slug,
    type: "Club",
    author: c.name,
    after: { description: c.description },
  })),
  ...data.people.map((p) => ({
    key: "profile/" + p.name,
    type: "Profile",
    author: p.name,
    after: { bio: p.bio, projects: p.portfolio.projects },
  })),
  ...data.posts.map((p) => ({
    key: p.key,
    type: p.format,
    author: p.author,
    after: { title: p.title, body: p.body, ...(p.category ? { category: p.category } : {}) },
  })),
  ...data.replies.map((p) => ({ key: p.key, type: "Reply", author: p.author, after: { body: p.body } })),
  ...data.polls.map((p) => ({ key: p.key, type: "Pulse", author: "", after: { question: p.question, options: p.options } })),
];
const edits = records.filter((r) => Object.hasOwn(before, r.key));
if (
  new Set(records.map((r) => r.key)).size !== 549 ||
  edits.length !== 25 ||
  Object.keys(before).length !== 25 ||
  data.hash !== "26bed5d041384ea5a969a19e6b03093cc7db3d5cb553c9eaf287c50f52eb9b0b"
)
  throw Error("Review the release inventory before proceeding");

async function main() {
  const [action, target, ...extra] = process.argv.slice(2);
  if (action === "--inventory" && !target) {
    console.log("key,kind,author,decision,previousTopic,topic,originalSHA256,currentSHA256");
    for (const r of records)
      console.log(
        [
          r.key,
          r.type,
          r.author,
          Object.hasOwn(before, r.key) ? "revised" : "retained",
          before[r.key]?.category ?? ("category" in r.after ? r.after.category : ""),
          "category" in r.after ? r.after.category : "",
          ...[before[r.key] ?? r.after, r.after].map(value => createHash("sha256").update(JSON.stringify(value)).digest("hex")),
        ].join(","),
      );
    return;
  }
  if (
    !["--dry-run", "--apply", "--restore", "--restore-dry-run"].includes(action) ||
    !["55437", "55438", "55439", "55442"].includes(target) ||
    extra.length
  )
    throw Error("Specify action and local port");
  const url = new URL(databaseUrl("development", "owner"));
  if (
    process.env.UNLINKED_DATABASE_TARGET !== "development" ||
    url.hostname !== "127.0.0.1" ||
    url.port !== target ||
    url.pathname !== "/unlinked_dev" ||
    url.username !== "unlinked_dev_owner" ||
    url.search ||
    url.hash
  )
    throw Error("Unexpected target");
  const revert = action.startsWith("--restore"),
    dry = action.endsWith("dry-run");
  const db = new Client({ connectionString: url.href });
  await db.connect();
  let phase = "local preflight";
  try {
    await db.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
    await db.query("SET LOCAL lock_timeout='2s'; SET LOCAL statement_timeout='5s'");
    const who = (
      await db.query(
        `SELECT current_database()='unlinked_dev' AND current_user=session_user AND current_user='unlinked_dev_owner'
 AND pg_get_userbyid(datdba)=current_user AND inet_server_addr()='127.0.0.1'::inet AND inet_server_port()=$1 AS ok
 FROM pg_database WHERE datname=current_database()`,
        [Number(target)],
      )
    ).rows[0];
    if (!who?.ok) throw Error();
    await migrationCount(db);
    await db.query("SELECT pg_advisory_xact_lock(221,549)");
    const changes: Record<string, number> = {};
    for (const { key, type, author, after } of edits) {
      phase = type + " " + key;
      const history = (
        await db.query(
          "SELECT record,restoring,digest FROM identity.library_edits WHERE entry=$1 ORDER BY changed_at DESC LIMIT 1",
          [key],
        )
      ).rows[0];
      const old = before[key],
        to = revert ? old : after,
        from = revert ? after : old;
      let sql: string, mutation: string;
      const params = [key, author];
      switch (type) {
        case "Club":
          sql =
            "SELECT slug AS id, description FROM community.clubs WHERE 'club/'||slug=$1 AND founding AND name=$2 FOR UPDATE";
          mutation =
            "UPDATE community.clubs SET description=$2::jsonb->>'description' WHERE slug=$1 AND founding";
          break;
        case "Profile":
          sql =
            "SELECT id,bio,portfolio->>'projects' AS projects FROM community.profiles p WHERE 'profile/'||username=$1 AND username=$2 AND example AND NOT EXISTS(SELECT FROM identity.account_profiles WHERE profile_id=p.id) FOR UPDATE";
          mutation =
            "UPDATE community.profiles SET bio=$2::jsonb->>'bio', portfolio=jsonb_set(portfolio,'{projects}',$2::jsonb->'projects') WHERE id=$1 AND example";
          break;
        case "Pulse":
          params.pop();
          sql = "SELECT id,question,options FROM community.pulse_polls WHERE catalog_key=$1 FOR UPDATE";
          mutation =
            "UPDATE community.pulse_polls p SET question=$2::jsonb->>'question',options=ARRAY(SELECT jsonb_array_elements_text($2::jsonb->'options')),version=version+1 WHERE id=$1 AND catalog_key IS NOT NULL AND NOT withdrawn AND NOT EXISTS(SELECT FROM identity.pulse_votes WHERE poll_id=p.id)";
          break;
        default:
          sql =
            "SELECT p.id,p.body" +
            (type === "Reply" ? "" : ",p.title") +
            (type === "Story"
              ? ",(SELECT category FROM community.stories WHERE post_id=p.id FOR UPDATE) AS category"
              : "") +
            " FROM community.posts p JOIN community.profiles a ON a.id=p.profile_id WHERE catalog_key=$1 AND a.username=$2 AND a.example AND p.purged_at IS NULL AND p.deleted_at IS NULL AND p.hidden_at IS NULL AND p.thread_removed_at IS NULL AND p.listed AND NOT EXISTS(SELECT FROM identity.account_profiles WHERE profile_id=a.id) FOR UPDATE OF p,a";
          mutation =
            "UPDATE community.posts SET title=coalesce($2::jsonb->>'title',title),body=$2::jsonb->>'body' WHERE id=$1 AND catalog_key IS NOT NULL";
      }
      const rows = (await db.query(sql, params)).rows;
      if (rows.length !== 1) throw Error();
      const { id, ...live } = rows[0];
      if (
        history &&
        (history.record !== id ||
          ![
            data.hash,
            "18b46a83ec022727dd48eeaa8d531cc64f270900649d898094f1d43b6dff395a",
            "2eabd6354c81a00b8e915aa8680ff3030b0a7eeeaec7c94e879e9f53ec3f3b5d",
            "a4e6f4b886a222ee7addbcc151f355fb66d0cf880c999782672a0b26213479ba",
            "fd9e8491972acfc34109f7ca9c05972d5a1475e50872c61ac30e23c8ca8a2057",
            predecessor,
          ].includes(history.digest))
      )
        throw Error();
      if (revert && (history?.digest !== data.hash || history.restoring)) continue;
      if (isDeepStrictEqual(live, to)) continue;
      if (!isDeepStrictEqual(live, from)) throw Error();
      if ((await db.query(mutation, [id, to])).rowCount !== 1) throw Error();
      if (
        type === "Story" &&
        (
          await db.query("UPDATE community.stories SET category=$2 WHERE post_id=$1", [
            id,
            (to as Record<string, string>).category,
          ])
        ).rowCount !== 1
      )
        throw Error();
      await db.query(
        "INSERT INTO identity.library_edits(entry,record,restoring,digest) VALUES($1,$2,$3,$4)",
        [key, id, revert, data.hash],
      );
      changes[type] = (changes[type] ?? 0) + 1;
    }
    await db.query(dry ? "ROLLBACK" : "COMMIT");
    console.log(
      "Verified local unlinked_dev",
      target,
      action,
      changes,
      "total",
      Object.values(changes).reduce((a, b) => a + b, 0),
    );
  } catch {
    await db.query("ROLLBACK");
    throw Error("Revision aborted at " + phase);
  } finally {
    await db.end();
  }
}
main().catch((e) => {
  console.error(
    e instanceof Error && e.message.startsWith("Revision aborted")
      ? e.message
      : "Invalid arguments or unavailable local database",
  );
  process.exitCode = 1;
});
