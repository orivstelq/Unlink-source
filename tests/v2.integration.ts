import "dotenv/config";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import test from "node:test";
import { Client } from "pg";
import { databaseName, databaseUrl } from "../scripts/database-env";

test("V2 permissions, concurrency, scoring and deletion", async (t) => {
  const open = (access: "owner" | "content" | "writer" | "safety") =>
    new Client({ connectionString: databaseUrl("test", access) });
  const owner = open("owner"),
    content = open("content"),
    writer = open("writer"),
    other = open("writer"),
    safety = open("safety");
  const dbs = [owner, content, writer, other, safety];
  const actors: { id: string; name: string; session: string; profile: string }[] = [];
  const k = "club-" + randomUUID().slice(0, 10);
  await Promise.all(dbs.map((db) => db.connect()));
  try {
    const db = databaseName("test");
    assert.deepEqual(
      (
        await owner.query(
          "SELECT current_database() db,current_user AS role,pg_try_advisory_lock(1936617316,1701737590) locked",
        )
      ).rows[0],
      { db, role: db + "_owner", locked: true },
    );
    assert.equal(
      (await owner.query("SELECT daily_posts FROM identity.community_settings")).rows[0].daily_posts,
      4,
    );
    for (let i = 0; i < 4; i++) {
      const name = "v2_" + randomUUID().slice(0, 8);
      const id = (
        await owner.query(
          "INSERT INTO identity.accounts(email,email_verified) VALUES($1,true) RETURNING id",
          [name + "@unlinked.example"],
        )
      ).rows[0].id;
      const session = (
        await owner.query(
          "INSERT INTO identity.auth_sessions(user_id,token,expires_at) VALUES($1,$2,now()+interval '1 hour') RETURNING id",
          [id, randomUUID()],
        )
      ).rows[0].id;
      const profile = (
        await owner.query("SELECT id FROM identity.complete_onboarding($1,$2)", [session, name])
      ).rows[0].id;
      actors.push({ id, name, session, profile });
    }
    const [a, b, c, d] = actors;
    const command = (actor: typeof a, op: string, v: object = {}, db = writer) =>
      db.query("SELECT community.member_command($1,$2,$3) result", [actor.session, op, JSON.stringify(v)]);
    const state = async (actor: typeof a) =>
      (await safety.query("SELECT community.member_state($1) AS data", [actor.session])).rows[0].data;
    await t.test(
      "writer cannot see tables, read role cannot issue commands, invalid sessions are denied",
      async () => {
        await assert.rejects(writer.query("SELECT * FROM identity.club_people"), { code: "42501" });
        await assert.rejects(command(a, "join", { club: k }, content), { code: "42501" });
        await assert.rejects(command({ ...a, session: randomUUID() }, "referral"), { code: "28000" });
        await assert.rejects(command(a, "link", { name: a.name }), { code: "UL404" });
        await command(a, "link", { name: b.name });
        await command(a, "link", { name: b.name });
        assert.deepEqual((await state(a)).linked, [b.name]);
        await command(b, "block", { name: a.name });
        assert.deepEqual((await state(a)).linked, []);
        await assert.rejects(command(a, "link", { name: b.name }), { code: "UL403" });
        await command(b, "unblock", { name: a.name });
        await command(a, "referral");
        await command(a, "referral");
        assert.equal((await state(a)).referral, "requested");
        await command(a, "insights-on");
        await command(a, "visit");
        assert.deepEqual(Object.values((await state(a)).insights), [1]);
        await command(a, "insights-off");
        assert.equal((await state(a)).insights, null);
      },
    );
    await t.test("only one of two simultaneous joins can take the last seat", async () => {
      await command(a, "create", {
        club: k,
        title: k,
        body: "Synthetic capacity test",
        interests: "Concurrency",
      });
      await command(a, "policy", { club: k, capacity: 2, admission: "open" });
      await assert.rejects(command(b, "policy", { club: k, capacity: 4, admission: "open" }), {
        code: "UL403",
      });
      const results = await Promise.allSettled([
        command(b, "join", { club: k }),
        command(c, "join", { club: k }, other),
      ]);
      assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
      assert.equal(results.find((r) => r.status === "rejected")?.reason.code, "UL409");
      const winner = results[0].status === "fulfilled" ? b : c;
      await command(a, "transfer", { club: k, name: winner.name });
      assert.equal((await state(winner)).roles[k], "captain");
      await command(winner, "leave", { club: k });
      assert.equal((await state(a)).roles[k], "captain");
      await command(a, "policy", { club: k, capacity: 2, admission: "apply" });
      await command(b, "join", { club: k });
      assert.equal((await state(b)).roles[k], "pending");
      await command(a, "approve", { club: k, name: b.name });
      await command(a, "deputy", { club: k, name: b.name });
      assert.equal((await state(b)).roles[k], "deputy");
    });
    await t.test("example contributors cannot log in, hold seats or inflate standings", async () => {
      await owner.query("BEGIN");
      try {
        const username = "starter_" + randomUUID().slice(0, 8);
        const profile = (
          await owner.query(
            "INSERT INTO community.profiles(username,username_normalized,example,affiliation) VALUES($1,$1,true,$2) RETURNING id",
            [username, k],
          )
        ).rows[0].id;
        const root = (
          await owner.query(
            "INSERT INTO community.posts(profile_id,room_id,title,body,catalog_key) SELECT $1,id,'Testing','Fixture body',$2 FROM community.rooms WHERE slug='dev-room' RETURNING id",
            [profile, username],
          )
        ).rows[0].id;
        await owner.query(
          "INSERT INTO community.posts(profile_id,room_id,title,body,catalog_key,is_reply,root_post_id,depth) SELECT profile_id,room_id,'Reply','Example reply',$2,true,id,1 FROM community.posts WHERE id=$1",
          [root, username + "/reply"],
        );
        assert.equal(
          (await owner.query("SELECT reply_count::int n FROM community.item_totals(ARRAY[$1::uuid])", [root]))
            .rows[0].n,
          0,
        );
        assert.equal(
          (
            await owner.query("SELECT * FROM community.credit_table('all',NULL) WHERE username=$1", [
              username,
            ])
          ).rowCount,
          0,
        );
        assert.equal(
          (
            await owner.query(
              "SELECT jsonb_array_length(c->'members') n FROM community.club_directory() c WHERE c->>'slug'=$1",
              [k],
            )
          ).rows[0].n,
          2,
        );
        await assert.rejects(
          owner.query("UPDATE identity.account_profiles SET profile_id=$1 WHERE account_id=$2", [
            profile,
            d.id,
          ]),
          /Example profile is reserved/,
        );
      } finally {
        await owner.query("ROLLBACK");
      }
    });
    const publish = (db: Client, key = randomUUID()) =>
      db.query("SELECT * FROM community.publish_post($1,'dev-room','Original',$2,$3)", [a.session, key, key]);
    const first = (await publish(writer)).rows[0].id;
    await t.test("rolling allowance is atomic and independent of deletion", async () => {
      const key = randomUUID();
      await publish(writer, key);
      assert.equal((await publish(writer, key)).rows[0].created, false);
      await publish(writer);
      const race = await Promise.allSettled([publish(writer), publish(other)]);
      assert.equal(race.filter((x) => x.status === "fulfilled").length, 1);
      assert.equal(race.find((x) => x.status === "rejected")?.reason.code, "UL424");
      assert.equal((await state(a)).left, 0);
      await owner.query("DELETE FROM community.posts WHERE profile_id=$1 AND id<>$2", [a.profile, first]);
      assert.equal((await state(a)).left, 0);
      await owner.query("UPDATE identity.originals SET posted=now()-interval '25 hours' WHERE person=$1", [
        a.profile,
      ]);
      assert.equal((await state(a)).left, 4);
    });
    await t.test(
      "credits ignore self and club votes, count unique recognition and respect moderation",
      async () => {
        const score = async () =>
          (
            await content.query("SELECT * FROM community.credit_table('all',NULL) WHERE username=$1", [
              a.name,
            ])
          ).rows[0];
        assert.equal((await score()).signals, 0);
        for (const actor of [a, b, c, c, d])
          await writer.query("SELECT community.set_like($1,$2,true)", [actor.session, first]);
        assert.equal((await score()).signals, 2);
        await command(c, "relay", { id: first, body: "A test reply", request: randomUUID() });
        await command(c, "relay", { id: first });
        const relays = () => content.query("SELECT * FROM community.shares('member',$1)", [c.name]);
        assert.equal((await relays()).rowCount, 1);
        await owner.query("UPDATE community.posts SET hidden_at=now() WHERE id=$1", [first]);
        assert.equal(await score(), undefined);
        assert.equal((await relays()).rowCount, 0);
      },
    );
    await t.test("deleting the captain succeeds and cascades private data", async () => {
      await owner.query("SELECT identity.purge_account($1,clock_timestamp())", [a.id]);
      assert.equal((await state(b)).roles[k], "captain");
      await assert.rejects(state(a), { code: "28000" });
      for (const table of [
        "originals",
        "referrals",
        "member_links",
        "club_people",
        "member_insights",
        "relays",
      ]) {
        assert.equal(
          (
            await owner.query("SELECT count(*)::int AS n FROM identity." + table + " WHERE person=$1", [
              a.profile,
            ])
          ).rows[0].n,
          0,
        );
      }
    });
  } finally {
    try {
      for (const actor of actors)
        await owner.query(
          "SELECT identity.purge_account(id,clock_timestamp()) FROM identity.accounts WHERE id=$1",
          [actor.id],
        );
      if (actors.length)
        await owner.query("DELETE FROM community.clubs WHERE slug=$1 AND name=$1 AND NOT founding", [k]);
    } finally {
      await Promise.all(dbs.map((db) => db.end()));
    }
  }
});
