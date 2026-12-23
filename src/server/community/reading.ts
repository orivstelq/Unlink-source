import "server-only";
import { currentIdentity } from "../auth/identity";
import { getSafetyDatabase, runtimeDatabaseTarget } from "../db/clients";
import { member, publicDb } from "./network";

export type SavedChange = { id: string; title: string; changed: Date; label: string };
// Restrict the private lookup to IDs and save times. Recheck visible content on the public role.
export async function recentSaves(h: Headers) {
  const { sessionId } = await currentIdentity(h);
  const db = await getSafetyDatabase(runtimeDatabaseTarget());
  return db.$queryRaw<
    { id: string; created_at: Date }[]
  >`SELECT id,created_at FROM community.career_saved_page(${sessionId}::uuid,NULL,NULL,NULL,12) WHERE post IS NOT NULL`;
}
export async function changesToSaved(ids: string[]) {
  if (!ids.length) return [];
  const [{ state, profile }, db] = await Promise.all([member(), publicDb()]);
  if (!state || !profile) return [];
  return db.$queryRaw<SavedChange[]>`
 SELECT p.id,p.title,greatest(p.updated_at,l.updated_at,q.at) AS changed,
 CASE WHEN l.updated_at>=p.updated_at AND l.updated_at>=coalesce(q.at,l.updated_at) THEN 'Author update'
 WHEN q.at>p.updated_at THEN 'New reply' WHEN p.format='Snippet' THEN 'New revision' ELSE 'Edited' END AS label
 FROM community.posts p JOIN community.profiles a ON a.id=p.profile_id
 LEFT JOIN LATERAL (SELECT updated_at FROM community.read_loop(p.id) WHERE state IN ('updated','resolved')) l ON true
 LEFT JOIN LATERAL (SELECT r.created_at AS at FROM community.posts r JOIN community.profiles b ON b.id=r.profile_id
 WHERE r.root_post_id=p.id AND r.listed AND r.is_reply AND r.catalog_key IS NULL AND r.thread_removed_at IS NULL
 AND r.profile_id<>${profile.id}::uuid AND NOT b.archived AND b.username<>ALL(${state.blocked}::text[])
 AND community.public_item_visible(r.id) ORDER BY r.created_at DESC,r.id DESC LIMIT 1) q ON true
 WHERE p.id=ANY(${ids.slice(0, 50)}::uuid[]) AND NOT p.is_reply AND p.listed AND NOT a.archived AND a.username<>ALL(${state.blocked}::text[])
 AND community.public_item_visible(p.id) AND p.profile_id<>${profile.id}::uuid`;
}
