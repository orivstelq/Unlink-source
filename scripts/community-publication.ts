import "dotenv/config";
import { createHash } from "node:crypto";
import { migrationCount, revision } from "./v2-manifest";
import { parseArgs } from "node:util";
import { Client } from "pg";
import { databaseUrl } from "./database-env";
import { managedTarget } from "./database-env";
import { connectManagedOwner, managedConnection } from "./managed-database";
import { catalog } from "./community-catalog";

const { values: args } = parseArgs({
  options: {
    target: { type: "string" },
    apply: { type: "boolean" },
    "dry-run": { type: "boolean" },
    inventory: { type: "boolean" },
    archive: { type: "string" },
    restore: { type: "string" },
    prominence: { type: "string" },
    rollback: { type: "boolean" },
    confirm: { type: "string" },
    club: { type: "string" },
    resume: { type: "boolean" },
  },
});
const data = catalog();
const managed = args.target === "managed";
const scope = args.club;
if (scope !== undefined && !data.clubs.some((c) => c.slug === scope)) throw Error("Unknown club");
const inScope = (p: { club: string }) => !scope || scope === p.club;
const people = data.people.filter(inScope);
const posts = data.posts.filter(inScope);
const replies = data.replies.filter((r) => posts.some((p) => p.key === r.root));
const clubs = data.clubs.filter((c) => !scope || scope === c.slug);
console.log(
  JSON.stringify({
    inventory: data.counts,
    hash: data.hash,
    selection: scope ?? "all",
    profiles: people.length,
    posts: posts.length,
    replies: replies.length,
    polls: scope ? 0 : data.polls.length,
  }),
);
if (args.inventory) {
  if (args.apply) throw Error("Inventory is read-only");
  console.log(JSON.stringify({ clubs, people, posts, replies, polls: scope ? [] : data.polls }, null, 2));
  process.exit(0);
}
const modes = ["archive", "restore", "prominence", "rollback", "resume"] as const;
const mode = modes.find((m) => args[m] !== undefined) ?? "publish";
if (
  modes.filter((m) => args[m] !== undefined).length > 1 ||
  (args.apply && args["dry-run"]) ||
  !["development", "managed"].includes(args.target ?? "")
)
  throw Error("Specify one action and --target development or managed");
if (scope && mode === "prominence") throw Error("Prominence is global. Omit --club.");
if (mode === "prominence" && !/^(100|[1-9]?[0-9])$/.test(args.prominence!))
  throw Error("Choose 0 through 100");
const subject = args.archive ?? args.restore;
if (subject !== undefined && !people.some((p) => p.name === subject)) throw Error("Unknown example");
const reviewed = {
  revision,
  target: args.target,
  project: managed ? process.env.UNLINKED_MANAGED_PROJECT_REF : "local",
  database: managed ? managedTarget(process.env).database : "unlinked_dev",
  hash: data.hash,
  mode,
  subject,
  scope,
  percent: args.prominence,
};
const confirmation = createHash("sha256").update(JSON.stringify(reviewed)).digest("hex");
if (
  managed &&
  (process.env.UNLINKED_DATABASE_TARGET !== "managed" ||
    process.env.UNLINKED_APPROVED_PROJECT !== reviewed.project ||
    (args.apply &&
      (args.confirm !== confirmation || process.env.UNLINKED_PUBLICATION_APPROVED !== confirmation)))
)
  throw Error("Managed publication needs the approved target, reviewed plan and owner authorization");
async function connect() {
  if (managed) return connectManagedOwner(managedConnection());
  const url = new URL(databaseUrl("development", "owner"));
  if (
    process.env.UNLINKED_DATABASE_TARGET !== "development" ||
    url.hostname !== "127.0.0.1" ||
    url.search ||
    url.pathname !== "/unlinked_dev"
  )
    throw Error("Local development only");
  const db = new Client({ connectionString: url.href });
  await db.connect();
  return db;
}
async function verify(db: Client) {
  const {
    rows: [who],
  } = await db.query(
    "SELECT current_database() AS db,current_user AS role,session_user AS login,pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname=current_database()",
  );
  if (
    who.db !== reviewed.database ||
    who.role !== who.db + "_owner" ||
    who.owner !== who.role ||
    who.login !== who.role
  )
    throw Error("Target mismatch");
  await migrationCount(db);
}
async function publish(db: Client) {
  const values = (items: unknown[]) => [JSON.stringify(items)];
  const names = people.map((p) => p.name);
  if (
    (
      await db.query("SELECT 1 FROM community.profiles WHERE username_normalized=ANY($1) AND NOT example", [
        names,
      ])
    ).rowCount
  )
    throw Error("Username conflict");
  if (
    (
      await db.query("SELECT 1 FROM community.clubs WHERE slug=ANY($1) AND NOT founding", [
        clubs.map((c) => c.slug),
      ])
    ).rowCount
  )
    throw Error("Club conflict");
  const inserted: Record<string, number | null> = {};
  inserted.clubs = (
    await db.query(
      `INSERT INTO community.clubs(slug,name,interests,description,founding)
 SELECT slug,name,interests,description,true FROM jsonb_to_recordset($1) c(slug text,name text,interests text,description text)
 ON CONFLICT(slug) DO NOTHING`,
      values(clubs),
    )
  ).rowCount;
  inserted.profiles = (
    await db.query(
      `INSERT INTO community.profiles(username,username_normalized,bio,example,portfolio,affiliation)
 SELECT name,name,bio,true,portfolio,club FROM jsonb_to_recordset($1) p(name text,bio text,club text,portfolio jsonb)
 ON CONFLICT(username_normalized) DO NOTHING`,
      values(people),
    )
  ).rowCount;
  if (
    (
      await db.query(
        "SELECT count(*)::int n FROM community.profiles WHERE username_normalized=ANY($1) AND example",
        [names],
      )
    ).rows[0].n !== names.length
  )
    throw Error("Profile ownership conflict");
  inserted.posts = (
    await db.query(
      `WITH input AS MATERIALIZED (SELECT * FROM jsonb_to_recordset($1)
 x(key text,author text,room text,club text,format text,title text,body text,category text,career jsonb)),
 made AS (INSERT INTO community.posts(profile_id,room_id,title,body,catalog_key,format,club_slug,listed,deadline,created_at)
 SELECT a.id,r.id,x.title,x.body,x.key,x.format,x.club,NOT a.archived,
 CASE WHEN x.format='Challenge' THEN now()+interval '30 days' END,clock_timestamp()
 FROM input x JOIN community.profiles a ON a.username=x.author AND a.example JOIN community.rooms r ON r.slug=x.room AND r.is_open
 ORDER BY x.key ON CONFLICT(catalog_key) DO NOTHING RETURNING id,created_at,catalog_key),
 stories AS (INSERT INTO community.stories SELECT m.id,x.category,m.created_at FROM made m JOIN input x ON x.key=m.catalog_key WHERE x.category IS NOT NULL),
 loops AS (INSERT INTO community.open_loops SELECT m.id,'pending',NULL,1,m.created_at FROM made m JOIN input x ON x.key=m.catalog_key WHERE x.format='Question')
 SELECT * FROM made`,
      values(posts),
    )
  ).rowCount;
  await db.query(
    `INSERT INTO community.structured_posts(post_id,kind,metadata)
 SELECT p.id,'crossroads',x.career FROM jsonb_to_recordset($1) x(key text,career jsonb)
 JOIN community.posts p ON p.catalog_key=x.key WHERE x.career IS NOT NULL AND p.purged_at IS NULL AND p.deleted_at IS NULL AND p.hidden_at IS NULL
 AND NOT EXISTS(SELECT FROM community.structured_posts s WHERE s.post_id=p.id)`,
    values(posts),
  );
  inserted.replies = 0;
  for (const nested of [false, true]) {
    inserted.replies +=
      (
        await db.query(
          `INSERT INTO community.posts(profile_id,room_id,title,body,is_reply,root_post_id,parent_id,depth,catalog_key,created_at)
    SELECT a.id,r.room_id,'Reply',x.body,true,r.id,b.id,CASE WHEN b.id IS NULL THEN 1 ELSE 2 END,x.key,clock_timestamp()
    FROM jsonb_to_recordset($1) x(key text,author text,body text,root text,parent text)
    JOIN community.profiles a ON a.username=x.author AND a.example JOIN community.posts r ON r.catalog_key=x.root
    LEFT JOIN community.posts b ON b.catalog_key=x.parent WHERE community.public_item_visible(r.id)
    ON CONFLICT(catalog_key) DO NOTHING`,
          values(replies.filter((r) => !!r.parent === nested)),
        )
      ).rowCount ?? 0;
  }
  if (
    (
      await db.query("SELECT count(*)::int n FROM community.posts WHERE catalog_key=ANY($1)", [
        posts.map((p) => p.key),
      ])
    ).rows[0].n !== posts.length
  )
    throw Error("Incomplete publication");
  if (!scope)
    inserted.polls = (
      await db.query(
        `WITH todo AS (
   SELECT x.*,row_number() OVER(ORDER BY x.key) AS n FROM jsonb_to_recordset($1) x(key text,question text,options text[])
    WHERE NOT EXISTS(SELECT FROM community.pulse_polls p WHERE p.catalog_key=x.key)),
 available AS (SELECT d.day,row_number() OVER(ORDER BY d.day) AS n FROM
   (SELECT (now() AT TIME ZONE 'UTC')::date+g AS day FROM generate_series(0,730) g)d
   WHERE NOT EXISTS(SELECT FROM community.pulse_polls p WHERE p.day=d.day))
 INSERT INTO community.pulse_polls(day,question,options,catalog_key)
 SELECT day,question,options,key FROM todo JOIN available USING(n)`,
        values(data.polls),
      )
    ).rowCount;
  if (
    !scope &&
    (
      await db.query("SELECT count(*)::int n FROM community.pulse_polls WHERE catalog_key=ANY($1)", [
        data.polls.map((p) => p.key),
      ])
    ).rows[0].n !== 90
  )
    throw Error("Insufficient unreserved dates");
  return inserted;
}
async function execute(db: Client) {
  if (mode === "publish") return publish(db);
  if (mode === "prominence")
    return {
      changed: (
        await db.query(
          "UPDATE identity.community_settings SET starter_percent=$1 WHERE starter_percent<>$1",
          [args.prominence],
        )
      ).rowCount,
    };
  const archive = mode === "archive" || mode === "rollback";
  const names = subject ? [subject] : people.map((p) => p.name);
  // Record only transitions caused by a rollback. A manual archive or restore
  // takes ownership of a profile even if it was already withdrawn.
  if (subject)
    await db.query("DELETE FROM identity.starter_withdrawals WHERE kind='profile' AND entry=$1", [subject]);
  const profiles = await db.query(
    `UPDATE community.profiles SET archived=$1
   WHERE example AND username=ANY($2) AND archived<>$1
   AND ($3 OR EXISTS(SELECT FROM identity.starter_withdrawals WHERE kind='profile' AND entry=username))
   RETURNING username AS entry`,
    [archive, names, mode !== "resume"],
  );
  const remember = async (kind: string, changes: { entry: string }[]) => {
    if (!changes.length || subject) return;
    const keys = changes.map((c) => c.entry);
    await db.query(
      archive
        ? "INSERT INTO identity.starter_withdrawals SELECT $1,unnest($2::text[]) ON CONFLICT DO NOTHING"
        : "DELETE FROM identity.starter_withdrawals WHERE kind=$1 AND entry=ANY($2)",
      [kind, keys],
    );
  };
  await remember("profile", profiles.rows);
  await db.query(
    `UPDATE community.posts p SET listed=NOT a.archived FROM community.profiles a
 WHERE p.profile_id=a.id AND a.example AND a.username=ANY($1)
 AND p.catalog_key IS NOT NULL AND p.listed=a.archived`,
    [names],
  );
  const result = { profiles: profiles.rowCount, clubs: 0, polls: 0 };
  if (!subject) {
    const groups = await db.query(
      `UPDATE community.clubs c SET retired=$1 WHERE c.founding AND c.slug=ANY($2) AND retired<>$1
    AND ($1 OR EXISTS(SELECT FROM identity.starter_withdrawals WHERE kind='club' AND entry=c.slug))
    AND NOT EXISTS(SELECT FROM identity.club_people WHERE club=c.slug)
    AND NOT EXISTS(SELECT FROM identity.club_links WHERE club=c.slug)
    AND NOT EXISTS(SELECT FROM community.posts WHERE club_slug=c.slug AND catalog_key IS NULL)
    RETURNING slug AS entry`,
      [archive, clubs.map((c) => c.slug)],
    );
    await remember("club", groups.rows);
    result.clubs = groups.rows.length;
    if (!scope) {
      const questions = await db.query(
        `UPDATE community.pulse_polls SET withdrawn=$1
       WHERE catalog_key=ANY($2) AND version=0 AND day>=(now() AT TIME ZONE 'UTC')::date AND withdrawn<>$1
       AND ($1 OR EXISTS(SELECT FROM identity.starter_withdrawals WHERE kind='pulse' AND entry=catalog_key))
       AND NOT EXISTS(SELECT FROM identity.pulse_votes WHERE poll_id=pulse_polls.id)
       RETURNING catalog_key AS entry`,
        [archive, data.polls.map((p) => p.key)],
      );
      await remember("pulse", questions.rows);
      result.polls = questions.rows.length;
    }
  }
  return result;
}
try {
  const db = await connect();
  try {
    await db.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
    await db.query(
      "SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='10s'; SELECT pg_advisory_xact_lock(441300,72)",
    );
    await verify(db);
    const result = await execute(db);
    await db.query(args.apply ? "COMMIT" : "ROLLBACK");
    console.log({ target: args.target, mode, applied: !!args.apply, result, confirmation });
  } finally {
    await db.end();
  }
} catch (error) {
  console.error(
    "Publication refused or rolled back.",
    (error as { code?: string }).code ??
      (error instanceof Error &&
      [
        "Username conflict",
        "Club conflict",
        "Migration mismatch",
        "Incomplete publication",
        "Target mismatch",
        "Insufficient unreserved dates",
        "Local development only",
      ].includes(error.message)
        ? error.message
        : "Check configuration and ownership."),
  );
  process.exitCode = 1;
}
