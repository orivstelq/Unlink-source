import "server-only";
import { createHash } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { discoveryQuery } from "@/lib/discovery-policy";
import { publicSearchText } from "@/lib/search-policy";
import { PostInputError } from "@/lib/post-policy";
import { parseFeedQuery, encodeFeedCursor } from "@/lib/feed-policy";
import { discover } from "../db/discovery";
import { runtimeDatabaseTarget } from "../db/clients";
import { activeField } from "../db/fields";
import { member, publicDb, prominence } from "./network";
import { searchKinds } from "@/lib/search-kinds";

export type Match = { id: string; title: string; summary: string; url: string; where: string; root?: string };
export async function searchLibrary(params: URLSearchParams) {
  const query = new URLSearchParams(params);
  const value = (k: string) => {
    if (query.getAll(k).length > 1) throw new PostInputError("Choose one " + k + ".");
    const v = query.get(k)?.trim() || "";
    query.delete(k);
    return v;
  };
  const club = value("club"),
    author = value("author").replace(/^@/, "").toLowerCase(),
    kind = value("kind");
  const type = query.get("type") || "posts";
  const special = type === "projects" || type === "replies";
  const scoped = !!(club || author || kind);
  if (
    (author && !/^[a-z0-9_]{3,30}$/.test(author)) ||
    (club && !/^[a-z0-9-]{1,40}$/.test(club)) ||
    (kind && !searchKinds.some((t) => t === kind)) ||
    (scoped && type !== "posts" && type !== "replies")
  )
    throw new PostInputError("Check the author, club and contribution type.");
  if (special) {
    value("type");
    query.set("type", "posts");
  }
  const cursor = query.get("cursor");
  if (special || scoped) {
    value("cursor");
  }
  const base = discoveryQuery(query);
  const options = { ...base, type: special ? type : base.type, club, author, kind } as const;
  const target = runtimeDatabaseTarget();
  if (!special && !scoped) {
    const result = await discover(query, target);
    const results: Match[] = result.results.map((r) => ({
      ...r,
      root: r.type === "posts" ? r.id : undefined,
      where:
        r.type === "posts"
          ? r.title.toLowerCase().includes(base.q.toLowerCase())
            ? "Title"
            : "Post text"
          : { profiles: "Profile", rooms: "Room", companies: "Company", fields: "Field" }[r.type],
    }));
    return { options, results, nextCursor: result.nextCursor };
  }
  if (special && (base.format || base.field))
    throw new PostInputError("Clear the post format and field for this search.");
  if (base.field && !(await activeField(base.field, target)))
    throw new PostInputError("Choose an active field.");
  const scope =
    "library:" +
    createHash("sha256")
      .update(JSON.stringify([type, club, author, kind, base.q, base.format, base.field]))
      .digest("hex")
      .slice(0, 20);
  const paging = parseFeedQuery(new URLSearchParams(cursor ? { cursor } : {}), scope);
  if (!base.q && !scoped) return { options, results: [] as Match[], nextCursor: null };
  const [{ state }, db, pct] = await Promise.all([member(), publicDb(), prominence()]);
  const blocked = state?.blocked ?? [];
  const { tsquery } = publicSearchText(base.q);
  const after = paging.cursor;
  const page = Prisma.sql`(${after?.createdAt ?? null}::timestamptz IS NULL OR (p.created_at,p.id)<(${after?.createdAt ?? null}::timestamptz,${after?.id ?? null}::uuid)) ORDER BY p.created_at DESC,p.id DESC LIMIT ${base.limit + 1}`;
  const reply = type === "replies";
  const document = reply
    ? Prisma.sql`to_tsvector('simple'::regconfig,p.body)`
    : Prisma.sql`to_tsvector('simple'::regconfig,p.title||' '||p.body)`;
  // Only the public projection of projects is searchable. Never search private drafts or review tables.
  const statement =
    type === "projects"
      ? Prisma.sql`
 SELECT p.id,p.created_at,p.username title,hit.description summary,p.username_normalized slug
 FROM community.profiles p CROSS JOIN LATERAL (
 SELECT description FROM (
 SELECT p.portfolio->>'projects' description UNION ALL SELECT p.portfolio->>'focus'
 UNION ALL SELECT concat_ws(' ',j->>'title',j->>'description',j->>'skills')
 FROM jsonb_array_elements(community.showcase(p.id)->'projects') j
 ) entries WHERE to_tsvector('simple',description) @@ to_tsquery('simple',${tsquery}) LIMIT 1
 ) hit WHERE NOT p.archived AND p.username<>ALL(${blocked}::text[]) AND (NOT p.example OR ${pct}>0) AND ${page}`
      : Prisma.sql`
 SELECT p.id,p.created_at,root.id slug,root.title,p.body summary
 FROM community.posts p JOIN community.posts root ON root.id=${reply ? Prisma.sql`p.root_post_id` : Prisma.sql`p.id`}
 JOIN community.profiles a ON a.id=p.profile_id JOIN community.profiles writer ON writer.id=root.profile_id
 WHERE ${reply ? Prisma.sql`p.is_reply` : Prisma.sql`NOT p.is_reply`} AND p.listed AND root.listed AND NOT root.is_reply
 AND p.thread_removed_at IS NULL AND root.thread_removed_at IS NULL AND p.hidden_at IS NULL AND p.deleted_at IS NULL AND p.purged_at IS NULL
 AND NOT a.archived AND NOT writer.archived AND a.username<>ALL(${blocked}::text[]) AND writer.username<>ALL(${blocked}::text[])
 AND community.public_item_visible(p.id) AND community.public_item_visible(root.id)
 AND (root.catalog_key IS NULL OR mod(abs(hashtext(root.catalog_key)::bigint),100)<${pct})
 AND (${!club} OR root.club_slug=${club}) AND (${!author} OR a.username_normalized=${author}) AND (${!kind} OR root.format=${kind})
 AND (${!base.format} OR EXISTS(SELECT FROM community.structured_posts s WHERE s.post_id=root.id AND s.kind=${base.format}))
 AND (${!base.field} OR EXISTS(SELECT FROM community.room_fields rf JOIN community.fields f ON rf.field_id=f.id WHERE rf.room_id=root.room_id AND f.status='active' AND f.slug=${base.field}))
 AND ${base.q ? Prisma.sql`${document} @@ to_tsquery('simple'::regconfig,${tsquery}::text)` : Prisma.sql`true`} AND ${page}`;
  const rows = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL statement_timeout='1500ms'`;
    return tx.$queryRaw<{ id: string; created_at: Date; title: string; summary: string; slug: string }[]>(
      statement,
    );
  });
  const more = rows.length > base.limit;
  if (more) rows.pop();
  const last = rows.at(-1);
  const results: Match[] = rows.map((r) => ({
    id: r.id,
    title: r.title,
    summary: r.summary,
    root: type === "projects" ? undefined : r.slug,
    where:
      type === "projects"
        ? "Project"
        : reply
          ? "Reply"
          : r.title.toLowerCase().includes(base.q.toLowerCase())
            ? "Title"
            : "Post text",
    url:
      type === "projects"
        ? "/u/" + encodeURIComponent(r.slug) + "#projects"
        : "/posts/" + r.slug + (reply ? "?reply=" + r.id + "#reply-" + r.id : ""),
  }));
  return {
    options,
    results,
    nextCursor:
      more && last
        ? encodeFeedCursor({ createdAt: last.created_at.toISOString(), id: last.id }, scope)
        : null,
  };
}
