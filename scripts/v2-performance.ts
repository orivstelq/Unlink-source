// Disposable PostgreSQL only. No synthetic account or activity is committed.
import "dotenv/config";
import { Client } from "pg";
import { databaseName, databaseUrl } from "./database-env";

const db = new Client({ connectionString: databaseUrl("test", "owner") });
const name = databaseName("test");
await db.connect();
try {
  await db.query("BEGIN");
  const row = (
    await db.query(
      "SELECT current_database() db,current_user AS login,pg_try_advisory_xact_lock(1936617316,1701737590) locked",
    )
  ).rows[0];
  if (row.db !== name || row.login !== name + "_owner" || !row.locked)
    throw Error("Isolated test database required");
  await db.query("SET LOCAL statement_timeout='5s'");
  await db.query(`
 CREATE TEMP TABLE authors ON COMMIT DROP AS
 SELECT i,gen_random_uuid() AS account,gen_random_uuid() AS profile,'probe_'||i AS username FROM generate_series(1,40) i;
 INSERT INTO identity.accounts(id,email,email_verified) SELECT account,username||'@unlinked.example',true FROM authors;
 INSERT INTO community.profiles(id,username,username_normalized) SELECT profile,username,username FROM authors;
 INSERT INTO identity.account_profiles(account_id,profile_id) SELECT account,profile FROM authors;
 INSERT INTO community.clubs(slug,name,interests,description)
 SELECT 'probe-'||i,'Test '||i,'Synthetic','Synthetic' FROM generate_series(1,10)i;
 INSERT INTO identity.club_people(club,person,role)
 SELECT 'probe-'||((i-1)/4+1),profile,CASE WHEN i%4=1 THEN 'captain' ELSE 'member' END FROM authors;
 INSERT INTO community.posts(profile_id,room_id,title,body,created_at,club_slug)
 SELECT a.profile,r.id,'Testing '||g,'A synthetic contribution in the rollback-only performance test. '||g||' '||a.username,
 now()-g*interval '15 hours','probe-'||((i-1)/4+1) FROM authors a CROSS JOIN generate_series(1,20)g
 CROSS JOIN community.rooms r WHERE r.slug='dev-room';
 INSERT INTO identity.item_likes(account_id,post_id) SELECT x.account,p.id FROM authors a JOIN community.posts p ON p.profile_id=a.profile
 JOIN authors x ON x.i=(a.i+6)%40+1;
 `);
  const total = (
    await db.query("SELECT count(*)::int n FROM community.posts p JOIN authors a ON p.profile_id=a.profile")
  ).rows[0].n;
  if (total !== 800) throw Error("Unexpected dataset");
  const plans = {
    calendar:
      "SELECT created_at::date,count(*) FROM community.posts WHERE profile_id=(SELECT profile FROM authors WHERE i=1) AND community.public_item_visible(id) GROUP BY 1",
    credits: "SELECT * FROM community.credit_table('all',NULL)",
    clubs: "SELECT * FROM community.club_directory()",
    feed: "SELECT * FROM community.feed_ids(NULL,NULL,NULL,20)",
    linked:
      "SELECT p.id FROM community.posts p WHERE p.profile_id IN (SELECT profile FROM authors WHERE i<5) AND NOT is_reply AND listed AND community.public_item_visible(p.id) ORDER BY created_at DESC,id DESC LIMIT 30",
  };
  for (const [label, sql] of Object.entries(plans)) {
    const ms: number[] = [];
    for (let sample = 0; sample < 20; sample++) {
      const plan = (await db.query("EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) " + sql)).rows[0]["QUERY PLAN"][0];
      ms.push(plan["Execution Time"]);
      if (!sample)
        console.log(
          label,
          plan.Plan["Node Type"],
          plan.Plan["Actual Rows"],
          "rows",
          plan.Plan["Shared Hit Blocks"],
          "buffer hits",
        );
    }
    console.log(label, "median ms", ms.sort((a, b) => a - b)[9], "p95 ms", ms[18]);
  }
} finally {
  await db.query("ROLLBACK");
  await db.end();
}
