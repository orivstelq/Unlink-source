import "dotenv/config";
import { randomUUID, createHash } from "node:crypto";
import assert from "node:assert/strict";
import test from "node:test";
import { Client } from "pg";
import { databaseName, databaseUrl, type DatabaseAccess } from "../scripts/database-env";
import { betaInviteDigest } from "../src/server/auth/beta-invites";

test("V2.2 permissions and lifecycle", async (t) => {
  const connections = (
    ["owner", "writer", "writer", "content", "safety", "moderation", "auth"] as DatabaseAccess[]
  ).map((access) => new Client({ connectionString: databaseUrl("test", access) }));
  const [db, writer, second, content, safety, mod, auth] = connections;
  await Promise.all(connections.map((c) => c.connect()));
  const names = ["one", "two"].map((k) => "v22-" + k + randomUUID().slice(0, 6));
  const accounts: string[] = [];
  const digests: string[] = [];
  const hash = (value: string) => createHash("sha256").update(value).digest("hex");
  const create = async (email = "member" + randomUUID() + "@unlinked.example") => {
    const name = "v22_" + randomUUID().slice(0, 8);
    const id = (
      await db.query("INSERT INTO identity.accounts(email,email_verified) VALUES($1,true) RETURNING id", [
        email,
      ])
    ).rows[0].id;
    accounts.push(id);
    const session = (
      await db.query(
        "INSERT INTO identity.auth_sessions(user_id,token,expires_at) VALUES($1,$2,now()+interval '1 hour') RETURNING id",
        [id, randomUUID()],
      )
    ).rows[0].id;
    const profile = (await db.query("SELECT id FROM identity.complete_onboarding($1,$2)", [session, name]))
      .rows[0].id;
    return { id, session, name, profile };
  };
  const act = async (
    who: { session: string },
    op: string,
    data: object,
    client = writer,
    fn = "contribute",
  ) =>
    (await client.query("SELECT community." + fn + "($1,$2,$3) AS val", [who.session, op, data])).rows[0].val;
  try {
    const name = databaseName("test");
    assert.deepEqual(
      (
        await db.query(
          "SELECT current_database() db,current_user AS role,pg_try_advisory_lock(1936617316,1701737590) locked",
        )
      ).rows[0],
      { db: name, role: name + "_owner", locked: true },
    );
    const [a, b, c] = [await create(), await create(), await create()];
    const manage = (op: string, data: object) => act(a, op, data, mod, "manage_brief");
    const command = (who: typeof a, op: string, data: object = {}) =>
      act(who, op, data, writer, "member_command");
    const publish = async (
      who: typeof a,
      format = "Discussion",
      body = "Public synthetic contribution " + randomUUID(),
    ) =>
      (
        await command(who, "write", {
          room: "dev-room",
          title: "Fixture " + randomUUID(),
          body,
          format,
          request: randomUUID(),
        })
      ).id;
    const showcase = async () =>
      (await content.query("SELECT community.showcase($1) AS data", [b.profile])).rows[0].data;
    const recap = async (who: typeof a) =>
      (await safety.query("SELECT community.recap($1,30) AS data", [who.session])).rows[0].data;
    await t.test("closed roles and forged sessions", async () => {
      for (const table of [
        "pins",
        "projects",
        "entries",
        "briefs",
        "reviews",
        "admissions",
        "assessments",
        "review_requests","blind_notes","blind_requests","credit_pending","credit_events","credit_balance","library_edits","brief_history",
      ])
        await assert.rejects(writer.query("SELECT * FROM identity." + table), { code: "42501" });
      await assert.rejects(act({ session: randomUUID() }, "pin", {}), { code: "28000" });
      await assert.rejects(act(a, "project", {}, content), { code: "42501" });
      await assert.rejects(manage("list", {}), { code: "UL403" });
      await assert.rejects(writer.query("SELECT identity.referral_decision($1,'decline')", [randomUUID()]), {
        code: "42501",
      });
      await db.query("INSERT INTO identity.moderator_memberships(account_id,enabled) VALUES($1,true)", [
        a.id,
      ]);
    });
    const ids = [await publish(b, "Snippet"), await publish(b), await publish(b), await publish(b)];
    await t.test("pin cap, concurrent writers, order and removal", async () => {
      await assert.rejects(act(a, "pin", { id: ids[0] }), { code: "UL403" });
      await act(b, "pin", { id: ids[0] });
      await act(b, "pin", { id: ids[0] });
      await act(b, "pin", { id: ids[1] });
      const race = await Promise.allSettled([
        act(b, "pin", { id: ids[2] }),
        act(b, "pin", { id: ids[3] }, second),
      ]);
      assert.equal(race.filter((r) => r.status === "fulfilled").length, 1);
      await act(b, "move", { id: ids[0], slot: "2" });
      assert.equal((await showcase()).pins[1].id, ids[0]);
      await act(b, "unpin", { id: ids[1] });
      assert.equal((await showcase()).pins.length, 2);
      await db.query("UPDATE community.posts SET hidden_at=now() WHERE id=ANY($1)", [ids.slice(2)]);
      assert.equal((await showcase()).pins.length, 1);
    });
    await t.test("projects and unsafe URLs", async () => {
      const data = { slot: "2", title: "Reader", description: "A reading aid", url: "https://example.org" };
      await act(b, "project", data);
      await assert.rejects(command(b, "portfolio", { github: "https://github.com.example.org/profile" }), {
        code: "22023",
      });
      await assert.rejects(act(b, "project", { ...data, url: "javascript:alert(1)" }), { code: "22023" });
      assert.deepEqual((await showcase()).projects, [data]);
    });
    await t.test("revision times, reviewer identity and resolution", async () => {
      const id = ids[0];
      const ask = (actor: typeof b, body: string) =>
        writer.query("SELECT community.ask_review($1,$2)", [actor.session, { id, body }]);
      const queue = () => content.query("SELECT * FROM community.code_requests() WHERE id=$1", [id]);
      await assert.rejects(ask(c, "Test the example."), { code: "UL403" });
      await ask(b, "Test the example.");
      assert.equal((await queue()).rows[0].revision, 1);
      await command(b, "revise", { id, body: "Updated text", revision: "0" });
      assert.equal((await queue()).rowCount, 0);
      await ask(b, "Review this version.");
      assert.equal((await queue()).rows[0].revision, 2);
      await ask(b, "");
      assert.equal((await queue()).rowCount, 0);
      const extra = (await content.query("SELECT community.post_extras($1) AS data", [id])).rows[0].data;
      assert.equal(extra.times.length, 2);
      assert.ok(Date.parse(extra.times[1]) >= Date.parse(extra.times[0]));
      const review = {
        id,
        revision: "2",
        lines: "1",
        body: "Try another test for a blank line before the first section of this script.",
        request: randomUUID(),
      };
      await assert.rejects(act(b, "review-code", review), { code: "UL403" });
      await act(c, "review-code", review);
      await act(c, "review-code", review);
      const reviews = async () =>
        (await content.query("SELECT community.review_list($1) AS data", [id])).rows;
      assert.equal((await reviews()).length, 1);
      const reply = (await reviews())[0].data.reply;
      await assert.rejects(act(c, "resolve-feedback", { id, reply }), { code: "UL403" });
      await act(b, "resolve-feedback", { id, reply });
      assert.equal((await reviews())[0].data.resolved, true);
      assert.equal((await recap(b)).received, 1);
    });
    const draft = {
      request: randomUUID(),
      kind: "challenge",
      title: "Reading a map",
      description: "Fit a street map on a single page.",
      objective: "Find an exit",
      requirements: "Include a scale",
      clubs: names.join(","),
      starts: new Date(Date.now() - 60000).toISOString(),
      deadline: new Date(Date.now() + 3600000).toISOString(),
    };
    await t.test("club permissions, applications, deputy approval and handover", async () => {
      for (const [i, who] of [b, c].entries())
        await command(who, "create", {
          club: names[i],
          title: names[i],
          interests: "Maps",
          body: "Find a route",
        });
      const club = names[0];
      await command(b, "policy", { club, capacity: "4", admission: "apply" });
      await command(a, "join", { club });
      await assert.rejects(command(c, "approve", { club, name: a.name }), { code: "UL403" });
      await command(b, "reject", { club, name: a.name });
      await command(a, "join", { club });
      await command(b, "approve", { club, name: a.name });
      await command(b, "deputy", { club, name: a.name });
      await assert.rejects(command(a, "policy", { club, capacity: "5", admission: "open" }), {
        code: "UL403",
      });
      const d = await create();
      await command(d, "join", { club });
      await command(a, "approve", { club, name: d.name });
      await command(b, "transfer", { club, name: d.name });
      await command(a, "leave", { club });
    });
    await t.test("cross-club challenge, duplicate submission, outcome, archive and reversal", async () => {
      await manage("draft", draft);
      assert.equal((await manage("list", {})).length, 1);
      await manage("publish", { id: draft.request });
      const id = (await manage("list", {}))[0].post;
      const data = {
        id,
        body: "Here is a detailed text submission. I would highlight the turn by the entrance first.",
        request: randomUUID(),
      };
      await assert.rejects(act(a, "entry", data), { code: "UL403" });
      await act(c, "entry", data);
      await act(c, "entry", data);
      await assert.rejects(act(c, "entry", { ...data, request: randomUUID() }), { code: "23505" });
      await assert.rejects(manage("complete", { id: draft.request, outcome: "A clear design." }), {
        code: "UL409",
      });
      const reply = (await content.query("SELECT community.review_list($1) data", [id])).rows[0].data.reply;
      const assess = (actor: typeof a, request = randomUUID()) =>
        writer.query("SELECT community.assess($1,$2)", [
          actor.session,
          {
            reply,
            request,
            body: "Try moving the entrance label below the blue dot to make space for the road name.",
          },
        ]);
      await assert.rejects(assess(b), { code: "UL403" });
      await db.query("UPDATE identity.briefs SET deadline=now()-interval '1 second' WHERE post=$1", [id]);
      await assert.rejects(assess(c), { code: "UL403" });
      // The captain has already used most of the interaction window in the
      // membership and portfolio tests. An independent reviewer exercises
      // the per-entry constraint without exhausting that separate limit.
      const reviewer = await create();
      const ticket = randomUUID();
      await assess(reviewer, ticket);
      await assess(reviewer, ticket);
      await assert.rejects(assess(reviewer), { code: "23505" });
      assert.equal(
        (await db.query("SELECT count(*)::int n FROM identity.assessments WHERE entry=$1", [reply])).rows[0]
          .n,
        1,
      );
      await manage("complete", { id: draft.request, outcome: "The entrance is easier to spot." });
      await manage("archive", { id: draft.request });
      assert.equal((await recap(c)).credits[0].amount, 3);
      await db.query("UPDATE community.posts SET hidden_at=now() WHERE id=$1", [id]);
      assert.equal((await recap(c)).credits.length, 0);
    });
    await t.test("scheduled question is private until its week, one per week and withdrawal", async () => {
      const week = {
        ...draft,
        kind: "weekly",
        request: randomUUID(),
        starts: new Date(Date.now() + 8 * 86400000).toISOString(),
      };
      await manage("draft", week);
      await manage("publish", { id: week.request });
      const id = (await manage("list", {}))[0].post;
      const read = () => content.query("SELECT id FROM community.posts WHERE id=$1", [id]);
      assert.equal((await read()).rowCount, 0);
      const dupe = randomUUID();
      await manage("draft", { ...week, request: dupe });
      await assert.rejects(manage("publish", { id: dupe }), { code: "23505" });
      await db.query("UPDATE identity.briefs SET starts=now()-interval '1 day' WHERE post=$1", [id]);
      assert.equal((await read()).rowCount, 1);
      await manage("withdraw", { id: week.request });
      assert.equal((await read()).rowCount, 0);
    });
    await t.test(
      "referral binding, expiration, redemption, replay, qualifying support and deletion",
      async () => {
        const email = randomUUID() + "@unlinked.example",
          address = hash(email),
          digest = betaInviteDigest(email, hash(randomUUID()));
        digests.push(digest);
        await command(c, "referral");
        await command(c, "referral");
        const requests = await db.query("SELECT id FROM identity.referrals WHERE person=$1", [c.profile]);
        assert.equal(requests.rowCount, 1);
        await db.query("SELECT identity.referral_decision($1,'approve',$2,$3)", [
          requests.rows[0].id,
          address,
          digest,
        ]);
        const allowed = async (d = digest) =>
          (await auth.query("SELECT identity.invite_available($1,$2) ok", [d, address])).rows[0].ok;
        assert.equal(await allowed(), true);
        assert.equal(await allowed(hash("wrong")), false);
        await db.query("UPDATE identity.admissions SET expires=now()-interval '1 second' WHERE digest=$1", [
          digest,
        ]);
        assert.equal(await allowed(), false);
        await db.query("UPDATE identity.admissions SET expires=now()+interval '1 day' WHERE digest=$1", [
          digest,
        ]);
        const recipient = await create(email);
        assert.equal(await allowed(), false);
        const id = await publish(
          recipient,
          "Discussion",
          "This example has enough substance to be considered. ".repeat(3) + randomUUID(),
        );
        await writer.query("SELECT community.set_like($1,$2,true)", [c.session, id]);
        assert.equal((await recap(c)).credits.length, 0);
        await writer.query("SELECT community.set_like($1,$2,true)", [a.session, id]);
        assert.equal((await recap(c)).credits[0].amount, 2);
        await db.query("SELECT identity.purge_account($1,clock_timestamp())", [recipient.id]);
        assert.equal((await recap(c)).credits.length, 0);
        assert.equal(await allowed(), false);
      },
    );
    await t.test("operator revocation denies redemption and digest reuse", async () => {
      const email = randomUUID() + "@unlinked.example",
        address = hash(email),
        digest = betaInviteDigest(email, hash(randomUUID()));
      digests.push(digest);
      await command(a, "referral");
      const request = (await db.query("SELECT id FROM identity.referrals WHERE person=$1", [a.profile]))
        .rows[0].id;
      await db.query("SELECT identity.referral_decision($1,'approve',$2,$3)", [request, address, digest]);
      await db.query("SELECT identity.referral_decision($1,'revoke')", [request]);
      assert.equal(
        (await auth.query("SELECT identity.invite_available($1,$2) ok", [digest, address])).rows[0].ok,
        false,
      );
      await assert.rejects(
        db.query("SELECT identity.referral_decision($1,'approve',$2,$3)", [request, address, digest]),
      );
    });
    await t.test("V2.2.1 private review has no public identity or public root before release",async()=>{
     const author=await create(),other=await create(),third=await create();
     const run=(u:typeof a,op:string,data:object={},client=writer)=>act(u,op,data,client,"blind");
     const body="Is there a clearer way to describe how I narrowed the cause to a gap in the arrival log?";
     const payload={title:"Private title "+randomUUID(),body,request:randomUUID()};
     await assert.rejects(run(author,"submit-blind",{...payload,body:body+" @identity"}),{code:"22023"});
     await run(author,"submit-blind",payload);await run(author,"submit-blind",payload);
     const mine=await run(author,"queue");assert.equal(mine.mine.length,1);assert.equal(mine.queue.length,0);
     const {id}=mine.mine[0];
     const preview=(await run(other,"queue")).queue;
     assert.deepEqual(preview,[{id,title:payload.title,body}]);
     await assert.rejects(run(author,"note-blind",{id,body}),{code:"UL403"});
     await assert.rejects(run(author,"release-blind",{id}),{code:"UL403"});
     await assert.rejects(run(other,"inspect"),{code:"UL403"});
     await assert.rejects(run(other,"remove",{id}),{code:"UL403"});
     await assert.rejects(run(other,"queue",{},content),{code:"42501"});
     await assert.rejects(run({...other,session:randomUUID()},"queue"),{code:"28000"});
     await command(third,"block",{name:author.name});
     assert.equal((await run(third,"queue")).queue.length,0);
     await assert.rejects(run(third,"note-blind",{id,body}),{code:"UL403"});
     const race=await Promise.allSettled([run(other,"note-blind",{id,body}),run(other,"note-blind",{id,body},second)]);
     assert.equal(race.filter(r=>r.status==="fulfilled").length,1);
     assert.equal((await run(other,"queue")).queue.length,0);
     assert.deepEqual((await run(author,"queue")).mine[0].notes,[body]);
     const read=()=>content.query("SELECT title FROM community.posts WHERE title=$1",[payload.title]);
     assert.equal((await read()).rowCount,0);
     await assert.rejects(run(other,"release-blind",{id}),{code:"UL403"});
     await run(author,"release-blind",{id});
     assert.equal((await read()).rowCount,1);
     assert.equal((await run(author,"queue")).mine.length,0);
     await run(other,"submit-blind",{...payload,request:randomUUID()});
     const next=(await run(other,"queue")).mine[0].id;
     await run(a,"remove",{id:next},mod);
     assert.equal((await run(other,"queue")).mine.length,0);
     await run(other,"submit-blind",{...payload,request:randomUUID()});
     await db.query("SELECT identity.purge_account($1,clock_timestamp())",[other.id]);
     assert.equal((await db.query("SELECT FROM identity.blind_requests WHERE author=$1",[other.profile])).rowCount,0);
    });
    await t.test("V2.2.1 draft edits serialize and reschedule one public root",async()=>{
      const moderator=await create();
      await db.query("INSERT INTO identity.moderator_memberships(account_id,enabled) VALUES($1,true)",[moderator.id]);
      const write=(op:string,p:object)=>act(moderator,op,p,mod,"manage_brief");
      const id=randomUUID(),week={kind:"weekly",starts:"2040-04-04T00:00:00Z",title:"Question for next week",description:"Which technique saved you the most time?"};
      await write("draft",{...week,request:id});
      const edit={...week,id,title:"Revised question",version:"0"};
      await assert.rejects(manage("edit-week",edit),{code:"UL404"});
      const parallel=new Client({connectionString:databaseUrl("test","moderation")});await parallel.connect();
      try{
       const results=await Promise.allSettled([write("edit-week",edit),act(moderator,"edit-week",edit,parallel,"manage_brief")]);
       assert.equal(results.filter(r=>r.status==="fulfilled").length,1);
      }finally{await parallel.end()}
      await assert.rejects(write("publish",{id,version:"0"}),{code:"UL409"});
      await write("publish",{id,version:"1"});
      const root=(await write("list",{}))[0].post;
      await write("edit-week",{...edit,title:"Scheduled revision",version:"2",starts:"2040-04-11T00:00:00Z"});
      const scheduled=(await write("list",{}))[0];
      assert.equal(scheduled.post,root);assert.equal(scheduled.version,3);assert.equal(new Date(scheduled.starts).getUTCDay(),1);
      assert.equal((await content.query("SELECT FROM community.posts WHERE id=$1",[root])).rowCount,0);
      assert.equal((await db.query("SELECT FROM identity.brief_history WHERE brief=$1",[id])).rowCount,4);
      await db.query("UPDATE identity.briefs SET starts=now()-interval '1 minute' WHERE id=$1",[id]);
      assert.equal((await content.query("SELECT title FROM community.posts WHERE id=$1",[root])).rows[0].title,"Scheduled revision");
      await assert.rejects(write("edit-week",{...edit,version:"4"}),{code:"UL409"});
      await write("withdraw",{id,version:"4"});
    });
    await t.test("V2.2.1 a reversed score retains a dated event, while retries have no effect",async()=>{
      const author=await create(),id=await publish(author);
      const events=async()=>(await db.query("SELECT * FROM identity.credit_events WHERE person=$1 ORDER BY changed_at",[author.profile])).rows;
      const initial=await events();
      assert.ok(initial.length>0);
      await db.query("UPDATE community.posts SET hidden_at=clock_timestamp() WHERE id=$1",[id]);
      await db.query("UPDATE community.posts SET hidden_at=hidden_at WHERE id=$1",[id]);
      const hidden=await events();assert.equal(hidden.length,initial.length+1);
      const reversal=hidden.at(-1);
      assert.equal(reversal.reverses,initial.at(-1).id);assert.equal(reversal.balance,0);
      assert.ok(reversal.amount<0&&reversal.changed_at);
      await db.query("UPDATE community.posts SET hidden_at=NULL WHERE id=$1",[id]);
      assert.equal((await events()).at(-1).balance,initial.at(-1).balance);
      assert.ok((await recap(author)).events.length>=3);
      await db.query("SELECT identity.purge_account($1,clock_timestamp())",[author.id]);assert.deepEqual(await events(),[]);
    });
    await t.test("account erasure revokes projections and sessions", async () => {
      await db.query("SELECT identity.purge_account($1,clock_timestamp())", [b.id]);
      assert.equal(await showcase(), null);
      await assert.rejects(recap(b), { code: "28000" });
      assert.equal(
        (await content.query("SELECT community.post_extras($1) data", [ids[0]])).rows[0].data,
        null,
      );
    });
  } finally {
    try {
      for (const id of accounts)
        await db.query(
          "SELECT identity.purge_account(id,clock_timestamp()) FROM identity.accounts WHERE id=$1",
          [id],
        );
      await db.query("DELETE FROM community.clubs WHERE slug=ANY($1) AND NOT founding", [names]);
      await db.query("DELETE FROM identity.admissions WHERE digest=ANY($1)", [digests]);
    } finally {
      await Promise.all(connections.map((c) => c.end()));
    }
  }
});
