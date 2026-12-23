import "server-only";
import { cache } from "react";
import { member, prominence, publicDb } from "./network";
import type { PublicPost } from "@/types/public";
import { topicWords } from "@/lib/recommendations";
import { discoveryPreferences } from "./reader-preferences";
import { emptyDiscovery } from "@/lib/reader-preferences";

export type Candidate = {
  id: string;
  username: string;
  title: string;
  excerpt: string;
  club: string | null;
  format: string | null;
  example: boolean;
  resolved: boolean;
  replies: number;
  interest: boolean;
};
// Candidate pools are bounded before reading engagement and outcomes.
// Only the public content connection sees these rows, so RLS applies to each branch.
export const suggestions = cache(async (post?: PublicPost) => {
  const [{ profile, state }, db, pct] = await Promise.all([member(), publicDb(), prominence()]);
  const prefs=profile?await discoveryPreferences():emptyDiscovery;
  const omit = [...(state?.blocked ?? []), profile?.username ?? ""];
  const clubs = [
    ...(state?.clubs ?? []),
    ...Object.entries(state?.roles ?? {})
      .filter(([, role]) => ["member", "deputy", "captain"].includes(role))
      .map(([k]) => k),
  ];
  const words = topicWords(post ? post.title + " " + post.body.slice(0, 180) : "");
  const term = words.join(" | ") || "unlink";
  return db.$queryRaw<Candidate[]>`
 WITH muted_rooms AS MATERIALIZED (SELECT id FROM community.rooms WHERE 'room:'||slug=ANY(${prefs.muted}::text[])),
 candidates AS MATERIALIZED (
 (SELECT id FROM community.posts WHERE NOT is_reply AND listed AND id<>ALL(${prefs.dismissed}::uuid[]) AND NOT coalesce('club:'||club_slug,'')=ANY(${prefs.muted}::text[]) AND room_id NOT IN (SELECT id FROM muted_rooms) AND hidden_at IS NULL AND deleted_at IS NULL AND purged_at IS NULL
 AND ${!!post} AND to_tsvector('simple'::regconfig,title||' '||body) @@ to_tsquery('simple',${term})
 ORDER BY created_at DESC LIMIT 24)
 UNION
 (SELECT id FROM community.posts WHERE NOT is_reply AND listed AND id<>ALL(${prefs.dismissed}::uuid[]) AND NOT coalesce('club:'||club_slug,'')=ANY(${prefs.muted}::text[]) AND room_id NOT IN (SELECT id FROM muted_rooms) AND (format IS NULL OR format IN ('Question','Editorial','Research','Build log','Discussion','Career','Peer review'))
 AND (catalog_key IS NULL OR mod(abs(hashtext(catalog_key)::bigint),100)<${pct})
 ORDER BY catalog_key IS NOT NULL,created_at DESC,id DESC LIMIT 36)
 UNION
 (SELECT id FROM community.posts WHERE NOT is_reply AND listed AND id<>ALL(${prefs.dismissed}::uuid[]) AND NOT coalesce('club:'||club_slug,'')=ANY(${prefs.muted}::text[]) AND room_id NOT IN (SELECT id FROM muted_rooms) AND (club_slug=${post?.club ?? null} OR format=${post?.format ?? "Question"})
 ORDER BY created_at DESC,id DESC LIMIT 20)
 UNION
 (SELECT id FROM community.posts WHERE NOT is_reply AND listed AND id<>ALL(${prefs.dismissed}::uuid[]) AND NOT coalesce('club:'||club_slug,'')=ANY(${prefs.muted}::text[]) AND room_id NOT IN (SELECT id FROM muted_rooms) AND ${!post} AND format='Discussion'
 ORDER BY created_at DESC,id DESC LIMIT 12)
 UNION
 (SELECT id FROM community.posts WHERE NOT is_reply AND listed AND id<>ALL(${prefs.dismissed}::uuid[]) AND NOT coalesce('club:'||club_slug,'')=ANY(${prefs.muted}::text[]) AND room_id NOT IN (SELECT id FROM muted_rooms) AND ${!post} AND format='Career'
 ORDER BY created_at DESC,id DESC LIMIT 8)
 ), totals AS MATERIALIZED (SELECT * FROM community.item_totals(ARRAY(SELECT id FROM candidates))),
 scored AS (
 SELECT p.id,a.username,p.title,left(p.body,420) excerpt,p.club_slug club,p.format,a.example,coalesce(l.state='resolved',false) resolved,t.reply_count::int replies,
 coalesce(p.club_slug=ANY(${clubs}::text[]) OR a.username=ANY(${state?.linked ?? []}::text[]) OR EXISTS(
 SELECT FROM community.profiles me WHERE me.id=${profile?.id ?? null}::uuid
 AND to_tsvector('simple',coalesce(me.portfolio->>'interests','')||' '||coalesce(me.portfolio->>'skills','')) @@ plainto_tsquery('simple',coalesce(p.club_slug,''))),false) interest,
 (CASE WHEN a.example THEN 0 ELSE 4 END+CASE WHEN p.club_slug=${post?.club ?? null} THEN 5 ELSE 0 END+
 CASE WHEN p.format=${post?.format ?? null} THEN 2 ELSE 0 END+
 CASE WHEN r.slug=${post?.room.slug ?? null} THEN 2 ELSE 0 END+
 CASE WHEN EXISTS(SELECT FROM community.room_fields a1 JOIN community.room_fields a2 USING(field_id) JOIN community.rooms source ON source.id=a2.room_id WHERE a1.room_id=p.room_id AND source.slug=${post?.room.slug ?? null}) THEN 1 ELSE 0 END+
 CASE WHEN l.state='resolved' THEN 2 ELSE 0 END+
 CASE WHEN NOT ${!!post} AND p.format IN ('Discussion','Career') THEN 0.45 ELSE 0 END+
 least(3,t.like_count+t.reply_count)-CASE WHEN EXISTS(SELECT 1 FROM community.posts hidden WHERE hidden.id=ANY(${prefs.dismissed}::uuid[]) AND (hidden.club_slug=p.club_slug OR hidden.room_id=p.room_id)) THEN 3 ELSE 0 END+
 1/(1+greatest(0,extract(epoch from now()-p.created_at))/86400)+
 CASE WHEN ${!!words.length} THEN ts_rank(to_tsvector('simple',p.title||' '||p.body),to_tsquery('simple',${term}))*42 ELSE 0 END+
 mod(abs(hashtext(p.id::text||current_date::text)::bigint),100)/100.0) score
 FROM totals t JOIN community.posts p USING(id) JOIN community.rooms r ON r.id=p.room_id
 JOIN community.profiles a ON a.id=p.profile_id LEFT JOIN LATERAL community.read_loop(p.id) l ON true
 WHERE p.id<>coalesce(${post?.id ?? null}::uuid,'00000000-0000-0000-0000-000000000000') AND NOT a.archived AND a.username<>ALL(${omit}::text[])
 AND (p.catalog_key IS NULL OR mod(abs(hashtext(p.catalog_key)::bigint),100)<${pct})
 AND p.id<>ALL(${prefs.dismissed}::uuid[])
 AND NOT (coalesce('club:'||p.club_slug,'')=ANY(${prefs.muted}::text[]) OR 'room:'||r.slug=ANY(${prefs.muted}::text[]))
 )
 SELECT id,username,title,excerpt,club,format,example,resolved,replies,interest FROM scored
 ORDER BY interest DESC,score DESC,id DESC LIMIT 40`;
});

type Preview = {
  root: string;
  id: string;
  username: string;
  excerpt: string;
  example: boolean;
  author: boolean;
};
export async function replyPreviews(posts: {id:string;replyCount?:number}[]) {
  const previews = new Map<string, Preview>();
  const ids = posts
    .filter((p) => p.replyCount !== 0)
    .map((p) => p.id)
    .slice(0, 51);
  if (!ids.length) return previews;
  const [db, { state }] = await Promise.all([publicDb(), member()]);
  // Reuse the exact first page (including unavailable placeholders) so the
  // anchor always exists. The page function and both joins enforce visibility.
  const rows = await db.$queryRaw<Preview[]>`
 SELECT DISTINCT ON (p.id) p.id AS root,q.id,a.username,a.example,q.author_id=p.profile_id AS author,left(q.body,400) AS excerpt
 FROM community.posts p CROSS JOIN LATERAL community.reply_page(p.id,NULL,NULL,20) q
 JOIN community.posts child ON child.id=q.id AND child.listed AND child.thread_removed_at IS NULL
 JOIN community.profiles a ON q.author_id=a.id
 WHERE p.id=ANY(${ids}::uuid[]) AND p.listed AND NOT p.is_reply AND p.thread_removed_at IS NULL
 AND NOT q.unavailable AND q.depth=1 AND NOT a.archived AND a.username<>ALL(${state?.blocked ?? []}::text[])
 AND length(btrim(q.body))>=24 AND ltrim(q.body) NOT LIKE '>%'
 ORDER BY p.id,a.example,(q.author_id<>p.profile_id) DESC,(length(q.body) BETWEEN 45 AND 300) DESC,q.created_at DESC,q.id DESC`;
  const indexes: number[] = [];
  for (const row of rows.sort(
    (a, b) => Number(a.example) - Number(b.example) || ids.indexOf(a.root) - ids.indexOf(b.root),
  )) {
    const i = posts.findIndex((p) => p.id === row.root);
    if (indexes.every((j) => Math.abs(i - j) >= 3)) {
      previews.set(row.root, row);
      indexes.push(i);
      if (previews.size === 3) break;
    }
  }
  return previews;
}
