import "dotenv/config";
import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { Client } from "pg";
import { databaseUrl, databaseName } from "../scripts/database-env";
import { admissionRequest, applyAdmission, prepareAdmission } from "../scripts/managed-admissions";
import { betaInviteDigest } from "../src/server/auth/beta-invites";

test("managed admission decisions and atomic signup proof on disposable database", async () => {
  for (const access of ["owner", "auth"] as const) {
    assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl("test", access)).hostname));
  }
  const owner = new Client({ connectionString: databaseUrl("test", "owner") });
  const auth = new Client({ connectionString: databaseUrl("test", "auth") });
  const other = new Client({ connectionString: databaseUrl("test", "auth") });
  await Promise.all([owner.connect(), auth.connect(), other.connect()]);
  const hash = (s: string) => createHash("sha256").update(s).digest("hex");
  const email = () => randomUUID() + "@example.test";
  const accounts: string[] = [], digests: string[] = [], retiredEmails: string[] = [];
  let founderProfile: string | undefined;
  const tx = async <T>(work: () => Promise<T>) => {
    await owner.query("BEGIN");
    try { const result = await work(); await owner.query("COMMIT"); return result; }
    catch (error) { await owner.query("ROLLBACK"); throw error; }
  };
  try {
    const target = databaseName("test");
    const { rows: [check] } = await owner.query("SELECT current_database() db,current_user AS role,pg_try_advisory_lock(1936617316,1701737590) locked");
    assert.deepEqual(check, { db: target, role: target + "_owner", locked: true });
    const founderEmail = email();
    retiredEmails.push(founderEmail);
    const { rows: [founder] } = await owner.query("INSERT INTO identity.accounts(email,email_verified) VALUES($1,true) RETURNING id", [founderEmail]);
    accounts.push(founder.id);
    const { rows: [session] } = await owner.query("INSERT INTO identity.auth_sessions(user_id,token,expires_at) VALUES($1,$2,now()+interval '1 hour') RETURNING id", [founder.id, randomUUID()]);
    const { rows: [profile] } = await owner.query("SELECT id FROM identity.complete_onboarding($1,'noalias')", [session.id]);
    founderProfile = profile.id;
    await owner.query("SELECT identity.set_moderator($1,true,'SYNTHETIC-ADMISSION')", [profile.id]);

    const issue = async (recipient = email()) => {
      const request = admissionRequest({ action: "issue", email: recipient, expires: new Date(Date.now()+3600000).toISOString() });
      const code = randomBytes(32).toString("hex");
      const digest = await tx(async () => applyAdmission(owner, request, await prepareAdmission(owner,request), code));
      assert.ok(digest);
      digests.push(digest);
      assert.equal(digest, betaInviteDigest(recipient, code));
      return { recipient, digest };
    };
    const available = async (recipient:string, digest:string) => (await auth.query("SELECT identity.invite_available($1,$2) ok",[digest, hash(recipient)])).rows[0].ok;
    const signup = (client:Client, recipient:string, digest:string) => client.query(
      "INSERT INTO identity.accounts(email,admission_digest) VALUES($1,$2) RETURNING id,admission_digest", [recipient,digest]);
    const first = await issue();
    assert.equal(await available(first.recipient,first.digest),true);
    assert.equal(await available(email(),first.digest),false);
    assert.equal(await available(first.recipient,hash("wrong")),false);
    await assert.rejects(signup(auth,first.recipient,hash("wrong")));
    await assert.rejects(signup(auth,email(),first.digest));
    // An overlapping revoke must win once it holds the admission row lock.
    await owner.query("BEGIN");
    const revoke = admissionRequest({action:"revoke",digest:first.digest});
    await applyAdmission(owner,revoke,await prepareAdmission(owner,revoke));
    const racing = signup(other,first.recipient,first.digest);
    const rejected = assert.rejects(racing);
    await owner.query("COMMIT");
    await rejected;
    assert.equal(await available(first.recipient,first.digest),false);

    const next = await issue(first.recipient);
    await assert.rejects(signup(auth,next.recipient,first.digest));
    await owner.query("UPDATE identity.admissions SET expires=now()-interval '1 second' WHERE digest=$1",[next.digest]);
    assert.equal(await available(next.recipient,next.digest),false);
    await assert.rejects(signup(auth,next.recipient,next.digest));
    await owner.query("UPDATE identity.admissions SET expires=now()+interval '1 hour' WHERE digest=$1",[next.digest]);
    const outcomes = await Promise.allSettled([signup(auth,next.recipient,next.digest),signup(other,next.recipient,next.digest)]);
    assert.equal(outcomes.filter(x=>x.status==="fulfilled").length,1);
    for (const outcome of outcomes) if (outcome.status==="fulfilled") {
      const row = outcome.value.rows[0];
      accounts.push(row.id);
      retiredEmails.push(next.recipient);
      assert.equal(row.admission_digest,null);
      assert.equal((await owner.query("SELECT count(*)::int n FROM identity.moderator_memberships WHERE account_id=$1",[row.id])).rows[0].n,0);
      await owner.query("SELECT identity.purge_account($1,clock_timestamp())",[row.id]);
    }
    assert.equal(await available(next.recipient,next.digest),false);
    await assert.rejects(issue(next.recipient));
    assert.throws(()=>admissionRequest({action:"issue",email:email(),expires:"2000-01-01T00:00:00Z"}));
  } finally {
    await owner.query("ROLLBACK");
    await owner.query("DELETE FROM identity.admissions WHERE digest=ANY($1)",[digests]);
    for(const id of accounts) await owner.query("SELECT identity.purge_account(id,clock_timestamp()) FROM identity.accounts WHERE id=$1",[id]);
    if (founderProfile) await tx(async () => {
      await owner.query("ALTER TABLE identity.moderator_access_events DISABLE TRIGGER audit_immutable");
      await owner.query("DELETE FROM identity.moderator_access_events WHERE profile_id=$1 AND reference='SYNTHETIC-ADMISSION'", [founderProfile]);
      await owner.query("ALTER TABLE identity.moderator_access_events ENABLE TRIGGER audit_immutable");
      await owner.query("DELETE FROM identity.retired_usernames WHERE digest=identity.lifecycle_digest('username','noalias')");
      for(const address of retiredEmails) await owner.query("DELETE FROM identity.retired_emails WHERE digest=identity.lifecycle_digest('email',$1)", [address]);
    });
    await Promise.all([owner.end(),auth.end(),other.end()]);
  }
});
