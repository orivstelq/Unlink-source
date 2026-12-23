import Link from "next/link";
import { member, publicDb, prominence } from "@/server/community/network";
import { varied } from "@/lib/recommendations";
import { excerpt } from "@/lib/excerpt";
import { discoveryPreferences } from "@/server/community/reader-preferences";
import { emptyDiscovery } from "@/lib/reader-preferences";
import s from "./network.module.css";

type Request = {
  id: string;
  title: string;
  club: string | null;
  username: string;
  example: boolean;
  format: string;
  prompt: string | null;
  body: string;
  interest: boolean;
};
export async function Opinions({ club, omit = [] }: { club?: string; omit?: string[] }) {
  const [{ profile, state }, db, pct] = await Promise.all([member(), publicDb(), prominence()]);
  const blocked = state?.blocked ?? [];
  const prefs=profile&&!club?await discoveryPreferences():emptyDiscovery;
  const rows = await db.$queryRaw<Request[]>`
 WITH pool AS MATERIALIZED (
 SELECT p.id,p.created_at,p.club_slug club,a.username,a.example,p.title,p.body,p.format,ask.prompt,
 coalesce(p.club_slug=ANY(${state?.clubs ?? []}::text[]) OR a.username=ANY(${state?.linked ?? []}::text[]),false) interest
 FROM community.posts p JOIN community.profiles a ON a.id=p.profile_id JOIN community.rooms room ON room.id=p.room_id
 LEFT JOIN community.code_requests() ask ON ask.id=p.id
 WHERE p.listed AND NOT p.is_reply AND p.thread_removed_at IS NULL AND NOT a.archived
 AND a.username<>ALL(${[...blocked, profile?.username ?? ""]}::text[])
 AND p.id<>ALL(${prefs.dismissed}::uuid[]) AND NOT (coalesce('club:'||p.club_slug,'')=ANY(${prefs.muted}::text[]) OR 'room:'||room.slug=ANY(${prefs.muted}::text[]))
 AND (${!club} OR p.club_slug=${club ?? null}) AND (p.deadline IS NULL OR p.deadline>now())
 AND (p.catalog_key IS NULL OR mod(abs(hashtext(p.catalog_key)::bigint),100)<${pct})
 AND (ask.id IS NOT NULL OR (length(trim(p.body))>=55 AND (p.format IN ('Question','Research','Career','Peer review') OR p.format IS NULL OR p.format='Discussion')
 AND (position('?' in p.title||p.body)>0 OR p.format IN ('Question','Career','Peer review'))))
 AND community.public_item_visible(p.id)
 ORDER BY a.example,ask.id IS NULL,p.created_at DESC,p.id DESC LIMIT 48
 )
 SELECT x.* FROM pool x WHERE NOT EXISTS (SELECT FROM community.read_loop(x.id) l WHERE l.state='resolved')
 AND NOT EXISTS(SELECT FROM community.posts r JOIN community.profiles b ON b.id=r.profile_id
 WHERE r.root_post_id=x.id AND r.is_reply AND r.listed AND r.thread_removed_at IS NULL AND NOT b.archived
 AND b.username<>x.username AND b.username<>ALL(${blocked}::text[]) AND community.public_item_visible(r.id)
 GROUP BY r.root_post_id HAVING count(DISTINCT b.id)>1)
 ORDER BY x.example,x.id=ANY(${omit}::uuid[]),x.prompt IS NULL,x.created_at DESC,x.id`;
  const picks = varied(
    rows.filter(r=>!omit.includes(r.id)),
    rows.some((r) => !r.example) ? 0 : Math.floor(new Date().getTime() / 86400000),
    club ? 2 : 3,
  );
  if (!picks.length) return null;
  return (
    <details className={s.opinions}>
      <summary>Needs another opinion</summary>
      {picks.map((p) => (
        <Link key={p.id} prefetch={false} href={"/posts/" + p.id + (p.prompt ? "#feedback" : "")}>
          <small>
            {p.example ? "Founding · " : ""}@{p.username} · {p.club || p.format || "Discussion"}
          </small>
          <strong>{p.title}</strong>
          {excerpt(p.prompt || p.body, 130)}
        </Link>
      ))}
    </details>
  );
}
