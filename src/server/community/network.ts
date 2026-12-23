import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { currentIdentity, currentPublicProfile, AccountAccessError } from "../auth/identity";
import { getContentDatabase, getSafetyDatabase, runtimeDatabaseTarget } from "../db/clients";
import { listPublicPosts } from "../db/content";
import { withViewer } from "./social";
import type { PublicProfile } from "@/types/public";

export type Club = {
  slug: string;
  name: string;
  interests: string;
  description: string;
  admission: "open" | "apply" | "invite";
  capacity: number;
  links: number;
  members: { name: string; role: string }[];
  created: string;
};
export type Network = {
  linked: string[];
  incoming: string[];
  blocked: string[];
  clubs: string[];
  roles: Record<string, string>;
  pending: { club: string; name: string; role: string }[];
  referral: string | null;
  insights: Record<string, number> | null;
  left: number;
  limit: number;
  next: string | null;
};
export type Score = {
  username: string;
  club: string | null;
  credits: number;
  contributions: number;
  days: number;
  helpful: number;
  reviewed: number;
  signals: number;
};
export const publicDb = () => getContentDatabase(runtimeDatabaseTarget());
export const directory = cache(async () => {
  const db = await publicDb();
  return (await db.$queryRaw<{ club: Club }[]>`SELECT community.club_directory() AS club`).map((x) => x.club);
});
export const scores = cache(async (period = "all", field: string | null = null) => {
  const db = await publicDb();
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL statement_timeout='2s'`;
    return tx.$queryRaw<Score[]>`SELECT * FROM community.credit_table(${period}::text,${field}::text)`;
  });
});
export const member = cache(async () => {
  const h = await headers();
  let profile: PublicProfile | null = null;
  let viewer: "guest" | "member" | "onboarding" | "unavailable" = "unavailable";
  let state: Network | null = null;
  try {
    profile = await currentPublicProfile(h);
    viewer = profile ? "member" : "onboarding";
    if (profile) {
      const { sessionId } = await currentIdentity(h);
      const db = await getSafetyDatabase(runtimeDatabaseTarget());
      const [row] = await db.$queryRaw<
        { value: Network }[]
      >`SELECT community.member_state(${sessionId}::uuid) AS value`;
      state = row.value;
    }
  } catch (e) {
    if (e instanceof AccountAccessError && e.status === 401) viewer = "guest";
  }
  return { profile, viewer, state };
});
export const prominence = cache(async () => {
  const db = await publicDb();
  return (await db.$queryRaw<{ n: number }[]>`SELECT community.prominence() n`)[0].n;
});
export async function selection(options: {
  club?: string;
  format?: string;
  user?: string;
  view?: string;
  field?:string;room?:string;days?:number;period?:string;
  exclude?: string;
  limit?: number;
}) {
  const { state, profile } = await member();
  const { club, format, user, view, exclude, limit = 30 } = options;
  const names = state?.linked ?? [],
    clubs = state?.clubs ?? [],
    blocked = state?.blocked ?? [];
  if (view === "linked" && !names.length && !clubs.length) return [];
  const [db, percent] = await Promise.all([publicDb(), prominence()]);
  // Linked uses the same chronological order before and after the totals gate.
  // Retain the full candidate pool for views that rerank or filter by activity.
  const batchSize = view === "linked" ? Math.min(100, limit) : 100;
  const rows = await db.$queryRaw<{ id: string }[]>`
 WITH recent AS MATERIALIZED (
 SELECT p.id,p.created_at,p.catalog_key,p.profile_id,p.club_slug,p.format,p.deadline,p.room_id
 FROM community.posts p JOIN community.profiles a ON a.id=p.profile_id
 WHERE NOT p.is_reply AND p.listed AND p.hidden_at IS NULL AND p.deleted_at IS NULL AND p.purged_at IS NULL
 AND (${options.room??null}::text IS NULL OR p.room_id IN(SELECT id FROM community.rooms WHERE slug=${options.room??null} AND is_open))
 AND (${options.field??null}::text IS NULL OR EXISTS(SELECT FROM community.room_fields rf JOIN community.fields f ON f.id=rf.field_id WHERE rf.room_id=p.room_id AND f.status='active' AND f.slug=${options.field??null}))
 AND (${options.days??0}::int=0 OR p.created_at>now()-make_interval(days=>${options.days??0}::int))
 AND (${club ?? null}::text IS NULL OR p.club_slug=${club ?? null})
 AND (${format ?? null}::text IS NULL OR p.format=${format ?? null})
 AND (${user ?? null}::text IS NULL OR a.username=${user ?? null})
 AND (${exclude ?? null}::uuid IS NULL OR p.id<>${exclude ?? null}::uuid)
 AND a.username<>ALL(${blocked}::text[])
 AND (${view ?? ""}<>'linked' OR a.username=ANY(${names}::text[]) OR p.club_slug=ANY(${clubs}::text[]))
 AND (${view ?? ""}<>'capsules' OR (p.format='Time capsule' AND a.username=${profile?.username ?? ""}))
 AND (${view ?? ""}<>'late' OR p.room_id IN (SELECT id FROM community.rooms WHERE slug='breakroom'))
 AND (${view ?? ""}<>'projects' OR (p.reviewed AND NOT a.example AND p.format IN ('Build log','Snippet')
 AND p.created_at>=CASE ${options.period??"all"} WHEN 'week' THEN date_trunc('week',now()) WHEN 'previous' THEN date_trunc('week',now())-interval '7 days'
 WHEN 'month' THEN date_trunc('month',now()) WHEN 'season' THEN date_trunc('quarter',now()) ELSE '-infinity'::timestamptz END
 AND p.created_at<CASE WHEN ${options.period??"all"}='previous' THEN date_trunc('week',now()) ELSE now() END))
 AND (${view ?? ""}<>'unanswered' OR ((p.format IN ('Question','Peer review') OR (coalesce(p.format,'Discussion')='Discussion' AND p.title LIKE '%?%')) AND (p.deadline IS NULL OR p.deadline>now()) AND NOT EXISTS(SELECT FROM community.read_loop(p.id) l WHERE l.state='resolved')))
 AND (${view ?? ""}<>'archive' OR (p.format='Challenge' AND p.deadline<=now()))
 AND (${view ?? ""}<>'review' OR p.format='Peer review')
 AND (${!!(format || club || user)} OR p.catalog_key IS NULL OR mod(abs(hashtext(p.catalog_key)::bigint),100)<${percent})
 ORDER BY p.catalog_key IS NOT NULL,p.created_at DESC,p.id DESC LIMIT ${batchSize}
 ), totals AS (SELECT * FROM community.item_totals(ARRAY(SELECT id FROM recent LIMIT 100))),
 trends AS (SELECT * FROM community.trend(ARRAY(SELECT id FROM recent WHERE ${view??""}='trending')))
 SELECT r.id FROM recent r JOIN totals t USING(id) LEFT JOIN trends z USING(id)
 -- The ranking counter intentionally excludes founding replies. Match addTotals here.
 WHERE (${view ?? ""}<>'unanswered' OR (t.reply_count=0 AND NOT EXISTS(
   SELECT FROM community.posts q WHERE q.root_post_id=r.id AND q.is_reply
   AND q.catalog_key IS NOT NULL AND q.listed AND q.thread_removed_at IS NULL
   AND community.public_item_visible(q.id))))
 AND (${view??""}<>'trending' OR z.people>0)
 ORDER BY r.catalog_key IS NOT NULL,CASE WHEN ${view ?? ""}='random' THEN random() END,
 CASE WHEN ${view ?? ""}='trending' THEN z.people/(1+extract(epoch from now()-r.created_at)/86400.0)^0.65 END DESC,
 CASE WHEN ${view ?? ""}='underrated' THEN t.like_count END,r.created_at DESC,r.id DESC LIMIT ${limit}`;
  const posts = await listPublicPosts({ ids: rows.map((r) => r.id), limit, showOutcomes:true }, runtimeDatabaseTarget());
  const byId=new Map(posts.map(p=>[p.id,p]));
  const ordered=rows.flatMap(r=>byId.get(r.id)??[]).filter(p=>view!=="unanswered"||p.replyCount===0);
  return withViewer(await headers(), ordered);
}
export async function shares(scope: string, subject: string) {
  const db = await publicDb();
  const rows = await db.$queryRaw<
    { id: string; by_name: string; comment_id: string | null }[]
  >`SELECT * FROM community.shares(${scope},${subject})`;
  const posts = await listPublicPosts({ ids: rows.map((r) => r.id), limit: 25 }, runtimeDatabaseTarget());
  return rows.flatMap((r) => posts.filter((p) => p.id === r.id).map((p) => ({ ...r, title: p.title })));
}
export const clubHighlights=cache(async()=>{
 const db=await publicDb();
 const slugs=(await directory()).map(c=>c.slug);
 return db.$queryRaw<{slug:string;title:string;id:string;challenge:boolean}[]>`
 SELECT k.slug, x.title,x.id,category.challenge
 FROM unnest(${slugs}::text[]) AS k(slug) CROSS JOIN (VALUES(true),(false)) category(challenge)
 CROSS JOIN LATERAL (
 SELECT p.id,p.title FROM community.posts p
 WHERE p.club_slug=k.slug AND p.listed AND NOT p.is_reply
 AND (CASE WHEN category.challenge THEN p.format='Challenge' AND p.deadline>now() ELSE p.format IS DISTINCT FROM 'Challenge' END)
 AND community.public_item_visible(p.id)
 ORDER BY p.catalog_key IS NOT NULL,p.created_at DESC,p.id DESC LIMIT 1) x`;
});
