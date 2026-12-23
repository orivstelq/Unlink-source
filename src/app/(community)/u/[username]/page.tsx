import {excerpt} from "@/lib/excerpt";

import { Avatar } from "@/components/identity-mark";
import s from "../../network.module.css";
import { publicDb } from "@/server/community/network";
import { Stream } from "../../network";
import { Portfolio } from "../../portfolio";
import Link from "next/link";
import {LocalTime} from "@/components/local-time";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { profilePage } from "@/server/db/discovery";
import { runtimeDatabaseTarget } from "@/server/db/clients";
import { withViewer } from "@/server/community/social";
import { currentPublicProfile, AccountAccessError } from "@/server/auth/identity";
import { PostInputError } from "@/lib/post-policy";
import { PostCard } from "../../post-card";
import { type Viewer } from "../../community-controls";
import type { Search } from "../../feed-view";
import styles from "./profile.module.css";
import reading from "../../reading.module.css";
export default async function UserProfile({
  params,
  searchParams,
}: {
  params: Promise<{ username: string }>;
  searchParams: Search;
}) {
  const { username } = await params;
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    if (Array.isArray(value)) for (const item of value) query.append(key, item);
    else if (value !== undefined) query.set(key, value);
  }
  const tab = query.get("tab") ?? "Posts";
  query.delete("tab");
  let page;
  try {
    page = await profilePage(username, query, runtimeDatabaseTarget());
  } catch (error) {
    if (error instanceof PostInputError)
      return (
        <>
          <h1>Refresh this profile.</h1>
          <p>{error.message}</p>
          <Link href={`/u/${encodeURIComponent(username)}`}>Public profile</Link>
        </>
      );
    throw error;
  }
  if (!page) notFound();
  const requestHeaders = await headers();
  let viewer: Viewer = "unavailable";
  let self = null;
  try {
    self = await currentPublicProfile(requestHeaders);
    viewer = self ? "member" : "onboarding";
  } catch (error) {
    if (error instanceof AccountAccessError && error.status === 401) viewer = "guest";
  }
  const profile = page.profile;
  const replies =
    tab === "Replies"
      ? await (
          await publicDb()
        ).$queryRaw<
          { id: string; root: string; body: string; title: string }[]
        >`SELECT q.id,p.id AS root,left(q.body,250) AS body,p.title FROM community.posts q JOIN community.posts p ON q.root_post_id=p.id WHERE q.profile_id=${profile.id}::uuid AND q.listed AND p.listed AND q.is_reply AND community.public_item_visible(q.id) AND community.public_item_visible(p.id) ORDER BY q.created_at DESC LIMIT 30`
      : [];
  return (
    <>
      <header className={styles.identity}>
        <Avatar name={profile.username} size={74} />
        <div>
          <h1 id="feed-heading" tabIndex={-1}>
            @{profile.username}
          </h1>
          {profile.example && (
            <span className={styles.note}><Link href="/guidelines#library">Fictional profile · Founding library</Link>{profile.archived ? " · Archived" : ""}</span>
          )}
          {profile.displayName && <h2 className={styles.displayName}>{profile.displayName}</h2>}
          {profile.bio && <p className={styles.body}>{profile.bio}</p>}
          <p>
            {profile.example ? "In the library since" : "Joined"}{" "}
            <LocalTime value={profile.joinedAt} dateOnly />{" "}
            · {profile.postCount} public {profile.postCount === 1 ? "post" : "posts"}
          </p>
          {self?.id === profile.id && (
            <p>
              <Link href="/settings/profile">Edit public profile</Link>
            </p>
          )}
        </div>
      </header>
      <Portfolio person={profile} />
      <nav className={s.sections} aria-label="Contributions">
        {["Posts", "Replies", "Projects", "Snippets"].map((label) => (
          <Link aria-current={tab === label ? "page" : undefined} key={label} href={"?tab=" + label}>
            {label}
          </Link>
        ))}
      </nav>
      {tab === "Replies" ? (
        replies.length ? (
          replies.map((r) => (
            <article key={r.id} className={s.section}>
              <Link href={"/posts/" + r.root + "?reply="+r.id+"#reply-" + r.id}>
                <strong>{excerpt(r.title)}</strong>
                <p>{excerpt(r.body,220)}</p>
              </Link>
            </article>
          ))
        ) : (
          <p>No public replies yet.</p>
        )
      ) : tab === "Projects" || tab === "Snippets" ? (
        <Stream options={{ user: profile.username, format: tab === "Projects" ? "Build log" : "Snippet" }} />
      ) : (
        <>
          <div className="visually-hidden">
            <h2>Public posts</h2>
          </div>
          <ol className={reading.feedList}>
            {(await withViewer(requestHeaders, page.posts)).map((post) => (
              <li key={post.id}>
                <PostCard post={post} viewer={viewer} profileId={self?.id} />
              </li>
            ))}
          </ol>
          {!page.posts.length && <p>No public posts in this view.</p>}
          {page.nextCursor && (
            <Link
              rel="next"
              href={`/u/${profile.username.toLowerCase()}?limit=${query.get("limit") ?? "20"}&cursor=${page.nextCursor}`}
            >
              Older public posts
            </Link>
          )}
        </>
      )}
    </>
  );
}
