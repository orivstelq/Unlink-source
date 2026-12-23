import { changesToSaved, recentSaves } from "@/server/community/reading";
import { groupDevelopments } from "@/lib/catch-up";
import { Digest } from "./digest";
import { excerpt } from "@/lib/excerpt";
import { headers } from "next/headers";
import { member, publicDb } from "@/server/community/network";
import { discussionInbox } from "@/server/community/discussions";
import { memberReveals } from "@/server/community/reveals";
import { ReturnLinks } from "@/components/reading-history";

export async function Returning({ compact = false, unreadRoots = [] }: { compact?: boolean; unreadRoots?: string[] }) {
  const [{ profile, state }, db, h] = await Promise.all([member(), publicDb(), headers()]);
  if (!profile || !state) return null;
  const clubs = [
    ...state.clubs,
    ...Object.entries(state.roles)
      .filter(([, v]) => ["captain", "member", "deputy"].includes(v))
      .map(([slug]) => slug),
  ];
  const [rows, inbox, issues, saved] = await Promise.all([
    db.$queryRaw<{ id: string; title: string; at: Date; label: string; child: string | null }[]>`
 WITH updates AS (
 (SELECT p.root_post_id id,root.title,p.created_at AS at,'Reply' label,p.id AS child
 FROM community.posts p JOIN community.posts root ON root.id=p.root_post_id JOIN community.profiles author ON author.id=p.profile_id JOIN community.profiles writer ON writer.id=root.profile_id LEFT JOIN community.posts parent ON parent.id=p.parent_id
 WHERE author.username<>ALL(${state.blocked}::text[]) AND p.is_reply AND p.listed AND root.listed AND NOT author.archived AND p.thread_removed_at IS NULL
 AND community.public_item_visible(p.id) AND community.public_item_visible(root.id) AND NOT writer.archived AND writer.username<>ALL(${state.blocked}::text[]) AND (root.profile_id=${profile.id}::uuid OR (parent.profile_id=${profile.id}::uuid AND community.public_item_visible(parent.id))) AND p.catalog_key IS NULL AND p.profile_id<>${profile.id}::uuid
 ORDER BY p.created_at DESC LIMIT 10)
 UNION ALL
 (SELECT p.id,p.title,p.created_at AS at,CASE WHEN p.format='Challenge' THEN 'Challenge' WHEN p.club_slug=ANY(${clubs}::text[]) THEN 'Club' ELSE 'Linked' END label,NULL::uuid AS child
 FROM community.posts p JOIN community.profiles a ON a.id=p.profile_id
 WHERE NOT p.is_reply AND p.listed AND p.catalog_key IS NULL AND p.profile_id<>${profile.id}::uuid
 AND a.username<>ALL(${state.blocked}::text[]) AND NOT a.archived AND community.public_item_visible(p.id)
 AND (p.club_slug=ANY(${clubs}::text[]) OR a.username=ANY(${state.linked}::text[]))
 AND (NOT ${compact} OR (p.format='Challenge' AND p.club_slug=ANY(${clubs}::text[]) AND p.deadline>now()))
 ORDER BY p.created_at DESC LIMIT 12)
 ) SELECT DISTINCT ON (id) * FROM updates ORDER BY id,at DESC`,
    discussionInbox(h),
    compact ? { items: [] } : memberReveals(h, { latest: true }),
    recentSaves(h).then(async (entries) => {
      const savedAt = new Map(entries.map((row) => [row.id, row.created_at]));
      const changes = await changesToSaved([...savedAt.keys()]);
      return changes.filter((row) => row.changed > savedAt.get(row.id)!);
    }),
  ]);
  const items = rows.map((r) => ({
    id: r.id,
    href: "/posts/" + r.id + (r.child ? "?reply=" + r.child + "#reply-" + r.child : ""),
    text: r.label + " · " + excerpt(r.title),
    at: r.at.toISOString(),
  }));
  for (const item of inbox.items.filter((i) => i.unread && i.state !== "pending"))
    items.push({
      id: item.postId,
      href: "/posts/" + item.postId + "#outcome",
      text: (item.state === "resolved" ? "Resolved" : "Update") + " · " + excerpt(item.title),
      at: item.updatedAt,
    });
  for (const issue of issues.items)
    items.push({
      id: issue.week,
      href: "/weekly-reveal?week=" + issue.week,
      text: "Weekly Reveal · " + issue.week,
      at: issue.releaseDay + "T00:00:00Z",
    });
  for (const row of saved)
    items.push({
      id: row.id,
      href:
        "/posts/" +
        row.id +
        (row.label === "Author update" ? "#outcome" : row.label === "New reply" ? "#replies" : ""),
      text: row.label + " · " + excerpt(row.title),
      at: row.changed.toISOString(),
    });
  const grouped = groupDevelopments(items.filter(item=>!unreadRoots.includes(item.id) || (!item.href.includes("?reply=") && !item.href.endsWith("#replies"))));
  if (compact)
    return (
      <Digest
        key={profile.id}
        owner={profile.id}
        items={grouped.filter((i) => Date.parse(i.at) > new Date().getTime() - 14 * 86400000).slice(0, 3)}
      />
    );
  const notices = new Set(inbox.items.map((i) => i.postId));
  return <ReturnLinks items={grouped.filter((i) => !notices.has(i.id)).slice(0, 20)} />;
}
