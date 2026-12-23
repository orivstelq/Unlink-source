// Local operator console. This command cannot create a code, change the
// configured invitation allowlist, open registration or contact a recipient.
import "dotenv/config";
import { Client } from "pg";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { databaseUrl, databaseName } from "./database-env";
import { betaInviteDigest, permitsBetaSignup } from "../src/server/auth/beta-invites";
import { migrationCount } from "./v2-manifest";

async function run() {
  const [, , target, op, ...extra] = process.argv;
  if (
    extra.length ||
    !(target === "test" || target === "development") ||
    !["list", "approve", "decline", "revoke", "expire"].includes(op) ||
    process.env.UNLINKED_DATABASE_TARGET === "managed"
  )
    throw Error();
  const uri = new URL(databaseUrl(target, "owner"));
  if (!["localhost", "127.0.0.1", "[::1]"].includes(uri.hostname)) throw Error();
  const db = new Client({ connectionString: uri.href });
  await db.connect();
  try {
    const database = databaseName(target);
    const [row] = (await db.query("SELECT current_database() db,current_user AS role")).rows;
    if (row.db !== database || row.role !== database + "_owner") throw Error();
    await migrationCount(db);
    if (op === "list") {
      const result =
        await db.query(`SELECT p.username,r.created_at,r.status,d.expires,d.redeemed IS NOT NULL AS signed_up,
 CASE WHEN d.revoked THEN 'revoked' WHEN d.redeemed IS NULL AND d.expires<=now() THEN 'expired' ELSE r.status END AS state
 FROM identity.referrals r JOIN community.profiles p ON r.person=p.id LEFT JOIN identity.admissions d ON d.referral=r.id
 ORDER BY r.created_at DESC LIMIT 100`);
      console.table(result.rows);
      return;
    }
    if (process.stdin.isTTY) throw Error();
    const input = JSON.parse(readFileSync(0, "utf8"));
    if (!/^[a-z0-9_]{3,30}$/i.test(input.username)) throw Error();
    await db.query("BEGIN");
    const [request] = (
      await db.query(
        `SELECT r.id,d.expires<=now() AND d.redeemed IS NULL AS expired FROM identity.referrals r
 JOIN community.profiles p ON p.id=r.person LEFT JOIN identity.admissions d ON d.referral=r.id
 WHERE p.username_normalized=lower($1) AND r.status IN ('approved','requested') FOR UPDATE OF r`,
        [input.username],
      )
    ).rows;
    if (!request || (op === "expire" && !request.expired)) throw Error();
    let address = null,
      code = null;
    if (op === "approve") {
      if (
        typeof input.email !== "string" ||
        input.email.length > 254 ||
        !/^\S+@\S+\.\S+$/.test(input.email) ||
        !permitsBetaSignup(process.env, input.email, input.code) ||
        !input.code
      )
        throw Error();
      address = createHash("sha256").update(input.email.trim().toLowerCase()).digest("hex");
      code = betaInviteDigest(input.email, input.code);
    }
    await db.query("SELECT identity.referral_decision($1,$2,$3,$4)", [
      request.id,
      op === "expire" ? "revoke" : op,
      address,
      code,
    ]);
    await db.query("COMMIT");
    console.log("Referral decision recorded locally. No message sent.");
  } finally {
    await db.end();
  }
}
run().catch(() => {
  console.error(
    "Referral operation refused. Check the local target, pending request and protected invitation configuration.",
  );
  process.exitCode = 1;
});
