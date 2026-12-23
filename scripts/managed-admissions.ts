import "dotenv/config";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, lstatSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute } from "node:path";
import type { Client } from "pg";
import { connectManagedOwner, managedConnection } from "./managed-database";
import { migrationCount, revision } from "./v2-manifest";
import { betaInviteDigest } from "../src/server/auth/beta-invites";

export type AdmissionRequest =
  | { action: "issue"; email: string; expires: string }
  | { action: "revoke"; digest: string };

const hash = (value: string) => createHash("sha256").update(value).digest("hex");

export function admissionRequest(value: unknown): AdmissionRequest {
  if (!value || typeof value !== "object") throw Error("Invalid request");
  const input = value as Record<string, unknown>;
  if (input.action === "issue" && Object.keys(input).sort().join(",") === "action,email,expires" &&
      typeof input.email === "string" && typeof input.expires === "string") {
    const email = input.email.trim().toLowerCase();
    const expires = new Date(input.expires);
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        !Number.isFinite(expires.getTime()) || expires.getTime() <= Date.now() ||
        expires.getTime() > Date.now() + 7 * 86400000) throw Error("Invalid recipient or expiry");
    return { action: "issue", email, expires: expires.toISOString() };
  }
  if (input.action === "revoke" && Object.keys(input).sort().join(",") === "action,digest" &&
      typeof input.digest === "string" && /^[a-f0-9]{64}$/.test(input.digest)) {
    return { action: "revoke", digest: input.digest };
  }
  throw Error("Invalid request");
}

// The operator connection must already be authenticated and ledger-checked.
// All callers run inside a transaction. Serialize decisions and count active
// invitations and historical redemptions together against the initial cap.
export async function prepareAdmission(db: Client, request: AdmissionRequest) {
  await db.query("SELECT pg_advisory_xact_lock(441300,86)");
  if (request.action === "revoke") {
    const { rows: [row] } = await db.query(
      "SELECT referral FROM identity.admissions WHERE digest=$1 AND NOT revoked AND redeemed IS NULL FOR UPDATE",
      [request.digest],
    );
    if (!row?.referral) throw Error("No revocable admission");
    return { referral: row.referral as string };
  }
  const { rows: [eligibility] } = await db.query(
    `SELECT identity.email_available($1) AND NOT EXISTS(SELECT FROM identity.accounts WHERE lower(btrim(email))=$1)
      AND NOT EXISTS(SELECT FROM identity.admissions WHERE address_hash=$2 AND NOT revoked) eligible,
      (SELECT count(*)::int FROM identity.admissions WHERE redeemed IS NOT NULL OR (NOT revoked AND expires>now())) capacity`,
    [request.email, hash(request.email)],
  );
  if (!eligibility.eligible || eligibility.capacity >= 10) throw Error("Recipient unavailable or cohort full");
  const { rows: [founder] } = await db.query(
    `SELECT p.id FROM community.profiles p JOIN identity.account_profiles a ON a.profile_id=p.id
      JOIN identity.moderator_memberships m ON m.account_id=a.account_id WHERE p.username_normalized='noalias' AND m.enabled
      AND (SELECT count(*) FROM identity.moderator_memberships WHERE enabled)=1`,
  );
  if (!founder) throw Error("Founder moderator missing");
  const { rows: [pending] } = await db.query(
    "SELECT id FROM identity.referrals WHERE person=$1 AND status IN ('requested','approved') FOR UPDATE",
    [founder.id],
  );
  if (pending) throw Error("Resolve the founder's pending referral before another issuance");
  return { founder: founder.id as string };
}

export async function applyAdmission(db: Client, request: AdmissionRequest, prepared: { founder?: string; referral?: string }, code?: string) {
  if (request.action === "revoke") {
    await db.query("SELECT identity.referral_decision($1,'revoke')", [prepared.referral]);
    return;
  }
  if (!prepared.founder || !code || !/^[a-f0-9]{64}$/.test(code)) throw Error("Missing issuance proof");
  const digest = betaInviteDigest(request.email, code);
  const { rows: [row] } = await db.query(
    "INSERT INTO identity.referrals(person) VALUES($1) RETURNING id", [prepared.founder],
  );
  await db.query("SELECT identity.referral_decision($1,'approve',$2,$3)", [row.id, hash(request.email), digest]);
  await db.query("UPDATE identity.admissions SET expires=$2 WHERE digest=$1", [digest, request.expires]);
  return digest;
}

function protectedInput(path: string) {
  const file = lstatSync(path);
  if (!file.isFile() || file.uid !== process.getuid?.() || (file.mode & 0o077) || file.size > 4096) throw Error("Protected input required");
  return admissionRequest(JSON.parse(readFileSync(path, "utf8")));
}

async function run() {
  const [mode, inputPath, outputPath, ...extra] = process.argv.slice(2);
  const project = process.env.UNLINKED_MANAGED_PROJECT_REF;
  if (!project || process.env.UNLINKED_DATABASE_TARGET !== "managed" ||
      process.env.UNLINKED_APPROVED_PROJECT !== project ||
      !inputPath || extra.length || !["--dry-run","--apply"].includes(mode)) throw Error("Target or arguments refused");
  const request = protectedInput(inputPath);
  if ((mode === "--apply" && request.action === "issue") !== !!outputPath) throw Error("Protected output required only for issuance");
  if (outputPath) {
    const directory = lstatSync(dirname(outputPath));
    if (!isAbsolute(outputPath) || !directory.isDirectory() || directory.uid !== process.getuid?.() || (directory.mode & 0o077))
      throw Error("Issuance receipt must be in an owner-only directory");
  }
  const fingerprint = hash(JSON.stringify({ project, revision, request }));
  if (mode === "--apply" && process.env.UNLINKED_ADMISSION_APPROVED !== fingerprint) throw Error("Plan approval required");
  const db = await connectManagedOwner(managedConnection());
  try {
    await migrationCount(db);
    await db.query("BEGIN");
    const prepared = await prepareAdmission(db, request);
    if (mode === "--dry-run") {
      await db.query("ROLLBACK");
      console.log(JSON.stringify({ action: request.action, eligible: true, fingerprint }));
      return;
    }
    const code = request.action === "issue" ? randomBytes(32).toString("hex") : undefined;
    const digest = await applyAdmission(db, request, prepared, code);
    if (request.action === "issue") {
      // Exclusive creation before commit. If commit status is uncertain, the
      // operator can reconcile the digest using the private receipt.
      writeFileSync(outputPath, JSON.stringify({ ...request, code, digest }), { flag: "wx", mode: 0o600 });
    }
    await db.query("COMMIT");
    console.log(JSON.stringify({ action: request.action, applied: true, fingerprint }));
  } finally {
    await db.end();
  }
}

if (process.argv[1]?.endsWith("/managed-admissions.ts")) {
  run().catch(() => {
    console.error("Admission operation stopped. Verify the target, eligibility and receipt before retrying.");
    process.exitCode = 1;
  });
}
