import { replyInput } from "@/lib/social-policy";
import { json, readMutation } from "@/server/auth/http";
import { assertExpectedPublicProfile, currentIdentity } from "@/server/auth/identity";
import { communityFailure, CommunityError } from "@/server/community/errors";
import { getModerationDatabase, getWriterDatabase, runtimeDatabaseTarget } from "@/server/db/clients";
import { PostInputError } from "@/lib/post-policy";

const fields: Record<string, string[]> = {
  "edit-reply":["id","prior","body"],
  "club-draft":["club","request","title","description","starts"],
  "club-edit":["club","id","title","description","starts","version"],
  "club-publish":["club","id","version"],
  "club-withdraw":["club","id","version"],
  "club-feature":["club","id"],
  "club-unfeature":["club","id"],
  pin: ["id"],
  unpin: ["id"],
  move: ["id", "slot"],
  project: ["slot", "title", "description", "skills", "repository", "url", "dates", "collaborators"],
  "remove-project": ["slot"],
  "ask-review": ["id", "body"],
  "review-code": ["id", "body", "revision", "lines", "request"],
  "resolve-feedback": ["id", "reply"],
  draft: [
    "request",
    "title",
    "description",
    "kind",
    "objective",
    "requirements",
    "clubs",
    "starts",
    "deadline",
    "homepage",
  ],
  "edit-week":["id","title","description","homepage","starts","version"],
  "submit-blind":["title","body","request"], "note-blind":["id","body"],"discard-blind":["id"],"release-blind":["id"],"remove-blind":["id"],
  publish: ["id","version"],
  withdraw: ["id","version"],
  complete: ["id", "outcome"],
  archive: ["id"],
  entry: ["id", "body", "request"],
  assess: ["reply", "body", "request"],
  moderate: ["club", "decision", "reason"],
  create: ["club", "title", "interests", "body"],
  link: ["name"],
  unlink: ["name"],
  block: ["name"],
  unblock: ["name"],
  join: ["club"],
  leave: ["club"],
  follow: ["club"],
  unfollow: ["club"],
  policy: ["club", "capacity", "admission"],
  report: ["club", "body"],
  invite: ["club", "name"],
  approve: ["club", "name"],
  reject: ["club", "name"],
  transfer: ["club", "name"],
  deputy: ["club", "name"],
  demote: ["club", "name"],
  remove: ["club", "name"],
  write: ["title", "body", "room", "club", "format", "deadline", "request"],
  revise: ["id", "body", "revision"],
  relay: ["id", "club", "room", "body", "request"],
  unrelay: ["id"],
  vote: ["id", "choice"],
  finish: ["id"],
  unfinish: ["id"],
  portfolio: [
    "focus", "ask", "figuring_out", "collaboration",
    "skills",
    "interests",
    "projects",
    "achievements",
    "honors",
    "research",
    "website",
    "orcid",
    "github",
    "professional",
  ],
  referral: [],
  "insights-on": [],
  "insights-off": [],
  visit: [],
};
export async function POST(request: Request) {
  let clubAction=false;
  try {
    const { op, ...payload } = await readMutation(request, 32768);
    if (
      typeof op !== "string" ||
      !Object.hasOwn(fields, op) ||
      Object.entries(payload).some(
        ([key, value]) =>
          !fields[op].includes(key) ||
          typeof value !== "string" ||
          value.includes("\0") ||
          !value.isWellFormed() ||
          value.length > 10000,
      ) ||
      !request.headers.has("x-unlinked-profile")
    )
      throw new PostInputError("Check your selection.");
    clubAction=op.startsWith("club-");
    if (op === "project" || op === "portfolio")
      for (const key of ["website", "github", "orcid", "professional", "repository", "url"]) {
        const url = payload[key];
        if (url && (typeof url !== "string" || !/^https:\/\/[^\s@]+$/i.test(url) || !URL.canParse(url)))
          throw new PostInputError("Use a public HTTPS link.");
      }
    if (op === "draft" || op==="edit-week" || op==="club-draft" || op==="club-edit") {
      for (const field of ["starts", "deadline"]) {
        const value = payload[field];
        if (
          value &&
          (typeof value !== "string" || !value.endsWith("Z") || !Number.isFinite(Date.parse(value)))
        )
          throw new PostInputError("Check the dates.");
      }
    }
    if (op === "review-code" && typeof payload.lines === "string" && payload.lines) {
      const [first, last] = payload.lines.split("-").map(Number);
      if (last < first) throw new PostInputError("Use a line number or range in ascending order.");
    }
    const { sessionId } = await currentIdentity(request.headers);
    await assertExpectedPublicProfile(request.headers);
    if (op === "moderate") {
      if (!["pause", "dismiss", "restore"].includes(String(payload.decision)))
        throw new PostInputError("Unknown decision.");
      const db = await getModerationDatabase(runtimeDatabaseTarget());
      await db.$executeRaw`SELECT community.club_review(${sessionId}::uuid,${payload.club}::text,${payload.decision}::text,${payload.reason}::text)`;
      return json({ ok: true });
    }
    const admin = ["edit-week","remove-blind","draft", "publish", "withdraw", "complete", "archive"].includes(op);
    const db = admin
      ? await getModerationDatabase(runtimeDatabaseTarget())
      : await getWriterDatabase(runtimeDatabaseTarget());
    const [result] = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL lock_timeout='2s'`;
      await tx.$executeRaw`SET LOCAL statement_timeout='4s'`;
      const body = JSON.stringify(payload);
      if(op==="edit-reply"){
        const replacement=replyInput({body:payload.body}).body;
        return tx.$queryRaw<{value:object}[]>`SELECT community.edit_reply(${sessionId}::uuid,${payload.id}::uuid,${payload.prior}::text,${replacement}::text) AS value`;
      }
      if(op.startsWith("club-")) return tx.$queryRaw<{value:object}[]>`SELECT community.club_editor(${sessionId}::uuid,${op},${body}::jsonb) AS value`;
      if(op.endsWith("-blind"))return tx.$queryRaw<{value:object}[]>`SELECT community.blind(${sessionId}::uuid,${op==="remove-blind"?"remove":op},${body}::jsonb) AS value`;
      if (admin)
        return tx.$queryRaw<
          { value: object }[]
        >`SELECT community.manage_brief(${sessionId}::uuid,${op},${body}::jsonb) AS value`;
      if (op === "assess")
        return tx.$queryRaw<
          { value: object }[]
        >`SELECT community.assess(${sessionId}::uuid,${body}::jsonb) AS value`;
      if (op === "ask-review")
        return tx.$queryRaw<
          { value: object }[]
        >`SELECT community.ask_review(${sessionId}::uuid,${body}::jsonb) AS value`;
      if (
        [
          "entry",
          "pin",
          "unpin",
          "move",
          "project",
          "remove-project",
          "review-code",
          "resolve-feedback",
        ].includes(op)
      )
        return tx.$queryRaw<
          { value: object }[]
        >`SELECT community.contribute(${sessionId}::uuid,${op},${body}::jsonb) AS value`;
      return tx.$queryRaw<
        { value: Record<string, string> }[]
      >`SELECT community.member_command(${sessionId}::uuid,${op}::text,${JSON.stringify(payload)}::jsonb) AS value`;
    });
    return json(result.value);
  } catch (error) {
    const meta = (
      error as { meta?: { driverAdapterError?: { cause?: { originalCode?: string } }; code?: string } }
    ).meta;
    const code = meta?.driverAdapterError?.cause?.originalCode ?? meta?.code;
    const failures: Record<string, [number, string]> = {
      "22023":[400,"Check the selected values and any line range."],
      UL403: [403, "You don’t have permission for this change."],
      UL404: [404, "This person or contribution is unavailable."],
      UL409: [409, "Check the available places or refresh to see the latest changes."],
      "23505": [409, "That entry already exists. Check for an earlier submission or club membership."],
      UL429: [429, "Please wait a minute before trying again."],
      UL424: [429, "No posting slots left in the last 24 hours."],
      "28000": [401, "Sign in again."],
    };
    if (code==="23505" && clubAction) return communityFailure(new CommunityError(409,"That week already has a question."));
    if (code && failures[code]) return communityFailure(new CommunityError(...failures[code]));
    if (code && /^(22|23)/.test(code))
      return communityFailure(new PostInputError("Check your fields and try again."));
    return communityFailure(error);
  }
}
