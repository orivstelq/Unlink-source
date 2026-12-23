import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { databaseName, databaseUrl, type DatabaseAccess } from "../scripts/database-env";

test("discussion read receipts and explicit discovery preferences stay private, visible and reversible",async t=>{
  const roles:DatabaseAccess[]=["owner","writer","safety","content","retention"];
  const clients=roles.map(role=>new Client({connectionString:databaseUrl("test",role)}));
  const [db,writer,safety,content,retention]=clients;
  const members:{id:string;session:string;profile:string;name:string}[]=[];
  await Promise.all(clients.map(c=>c.connect()));
  try{
    assert.equal((await db.query("SELECT current_database() db")).rows[0].db,databaseName("test"));
    const create=async()=>{
      const name="rtest_"+randomUUID().slice(0,8);
      const id=(await db.query("INSERT INTO identity.accounts(email,email_verified) VALUES($1,true) RETURNING id",[name+"@unlinked.example"])).rows[0].id;
      const session=(await db.query("INSERT INTO identity.auth_sessions(user_id,token,expires_at) VALUES($1,$2,now()+interval '1 hour') RETURNING id",[id,randomUUID()])).rows[0].id;
      const profile=(await db.query("SELECT id FROM identity.complete_onboarding($1,$2)",[session,name])).rows[0].id;
      const row={id,session,profile,name};members.push(row);return row;
    };
    const a=await create(), b=await create(), c=await create();
    const root=(await writer.query("SELECT community.member_command($1,'write',$2) AS result",[a.session,{room:"dev-room",title:"Synthetic unread fixture",body:"Synthetic discussion for private unread state.",format:"Discussion",request:randomUUID()}])).rows[0].result.id;
    const reply=async(user:typeof a,parent:string|null=null)=>(await writer.query("SELECT * FROM community.publish_reply($1,$2,$3,$4,$5)",[user.session,root,parent,"Synthetic response "+randomUUID(),randomUUID()])).rows[0].id as string;
    const state=async(user:typeof a,ids:string[]=[]) => (await safety.query("SELECT * FROM community.discussion_reply_state($1,$2,$3)",[user.session,root,ids])).rows[0];
    const first=await reply(b);
    const mark=(user:typeof a,ids:string[],all=false)=>writer.query("SELECT community.acknowledge_discussion_replies($1,$2,$3,$4)",[user.session,root,ids,all]);
    const preferences=(user:typeof a)=>safety.query("SELECT * FROM community.discovery_preferences($1)",[user.session]).then(r=>r.rows[0]);
    const change=(user:typeof a,action:string,id:string|null=null,topic:string|null=null)=>writer.query("SELECT community.change_discovery_preferences($1,$2,$3,$4)",[user.session,action,id,topic]);
    await t.test("read state counts only eligible replies, and viewing one does not acknowledge the next",async()=>{
      await writer.query("SELECT community.set_discussion_follow($1,$2,true)",[c.session,root]);
      const second=await reply(b,first);
      assert.equal((await state(a,[first,second])).unread,2);
      assert.deepEqual((await state(a,[first,second])).visible_unread.sort(),[first,second].sort());
      assert.equal((await state(c,[first,second])).unread,1);
      assert.equal((await state(b)).unread,0);
      await mark(a,[first]);
      await mark(a,[first]);
      assert.equal((await state(a,[second])).first_reply,second);
      assert.equal((await state(a,[second])).unread,1);
      assert.equal((await state(c)).unread,1);
      assert.equal((await safety.query("SELECT * FROM community.discussion_reply_inbox($1)",[a.session])).rows[0].first_reply,second);
      await db.query("UPDATE community.posts SET hidden_at=now() WHERE id=$1",[second]);
      assert.equal((await state(a)).unread,0);
      assert.equal((await state(c)).unread,0);
      await mark(c,[second]);
      assert.equal((await db.query("SELECT count(*)::int n FROM identity.discussion_reply_reads WHERE account_id=$1",[c.id])).rows[0].n,0);
      const third=await reply(b);
      await mark(a,[],true);
      assert.equal((await state(a,[third])).unread,0);
      assert.equal((await state(c,[third])).unread,1);
    });
    await t.test("unrelated blocks never hide a reply and restricted or unlisted replies cannot be counted",async()=>{
      const d=await create();
      await writer.query("SELECT community.member_command($1,'block',$2)",[d.session,{name:b.name}]);
      const next=await reply(b);
      assert.ok((await state(a,[next])).visible_unread.includes(next));
      assert.ok((await state(c,[next])).visible_unread.includes(next));
      await writer.query("SELECT community.member_command($1,'block',$2)",[b.session,{name:c.name}]);
      assert.ok(!(await state(c,[next])).visible_unread.includes(next));
      assert.ok((await state(a,[next])).visible_unread.includes(next));
      await db.query("UPDATE community.posts SET listed=false WHERE id=$1",[next]);
      assert.ok(!(await state(a,[next])).visible_unread.includes(next));
    });
    await t.test("author update timestamps preserve unchanged parts during edits",async()=>{
      await writer.query("SELECT community.update_loop($1,$2,'updated',$3,0)",[a.session,root,"First observation."]);
      const first=(await content.query("SELECT community.read_loop_update_times($1) AS value",[root])).rows[0].value;
      assert.equal(first.length,1);
      await writer.query("SELECT community.update_loop($1,$2,'updated',$3,1)",[a.session,root,"First observation.\n\n⋯\n\nSecond observation."]);
      const both=(await content.query("SELECT community.read_loop_update_times($1) AS value",[root])).rows[0].value;
      assert.equal(both.length,2);assert.equal(both[0],first[0]);
      await writer.query("SELECT community.update_loop($1,$2,'resolved',$3,2)",[a.session,root,"Second observation."]);
      const remaining=(await content.query("SELECT community.read_loop_update_times($1) AS value",[root])).rows[0].value;
      assert.deepEqual(remaining,[both[1]]);
    });
    await t.test("new optional portfolio fields are deliberate public text and use the existing authorization",async()=>{
      await writer.query("SELECT community.member_command($1,'portfolio',$2)",[a.session,{figuring_out:"A paper model",collaboration:"Open to small prototypes"}]);
      const row=(await content.query("SELECT portfolio FROM community.profiles WHERE id=$1",[a.profile])).rows[0].portfolio;
      assert.equal(row.figuring_out,"A paper model");assert.equal(row.collaboration,"Open to small prototypes");
      await assert.rejects(writer.query("SELECT community.member_command($1,'portfolio',$2)",[a.session,{figuring_out:"a".repeat(401)}]));
      await writer.query("SELECT community.member_command($1,'portfolio',$2)",[a.session,{figuring_out:"",collaboration:""}]);
    });
    await t.test("recommendations are explicit, bounded and undoable for each account",async()=>{
      await change(a,"dismiss",root);
      await change(a,"mute",null,"room:dev-room");
      assert.deepEqual(await preferences(a),{dismissed:[root],muted:["room:dev-room"]});
      assert.deepEqual(await preferences(b),{dismissed:[],muted:[]});
      await change(a,"restore",root);
      await change(a,"unmute",null,"room:dev-room");
      assert.deepEqual(await preferences(a),{dismissed:[],muted:[]});
      await change(a,"mute",null,"room:dev-room");
      await change(a,"reset");
      assert.deepEqual(await preferences(a),{dismissed:[],muted:[]});
      await change(a,"dismiss",root);
      await assert.rejects(change(a,"mute",null,"room:unknown"),{code:"UL404"});
    });
    await t.test("restricted roles, session revocation, retention and deletion",async()=>{
      for(const client of [writer,safety,content])for(const table of ["discussion_reply_reads","discovery_preferences"])
        await assert.rejects(client.query("SELECT * FROM identity."+table),{code:"42501"});
      await assert.rejects(content.query("SELECT * FROM community.discussion_reply_state($1,$2,$3)",[a.session,root,[]]),{code:"42501"});
      await assert.rejects(change({...a,session:randomUUID()},"reset"),{code:"28000"});
      await db.query("UPDATE identity.discussion_reply_reads SET read_at=now()-interval '91 days' WHERE account_id=$1",[a.id]);
      assert.ok((await retention.query("SELECT identity.run_retention(100,true,'all') AS result")).rows[0].result.counts.expiredReplyReads>=1);
      await retention.query("SELECT identity.run_retention(100,false,'all')");
      assert.equal((await db.query("SELECT count(*)::int n FROM identity.discussion_reply_reads WHERE account_id=$1",[a.id])).rows[0].n,0);
      await mark(a,[first]);
      await db.query("SELECT identity.purge_account($1,clock_timestamp())",[a.id]);
      assert.equal((await db.query("SELECT count(*)::int n FROM identity.discovery_preferences WHERE account_id=$1",[a.id])).rows[0].n,0);
      assert.equal((await db.query("SELECT count(*)::int n FROM identity.discussion_reply_reads WHERE account_id=$1",[a.id])).rows[0].n,0);
      await assert.rejects(preferences(a),{code:"28000"});
    });
  }finally{
    for(const m of members)await db.query("SELECT identity.purge_account(id,clock_timestamp()) FROM identity.accounts WHERE id=$1",[m.id]);
    await Promise.all(clients.map(c=>c.end()));
  }
});
