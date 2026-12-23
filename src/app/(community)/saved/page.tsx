import {changesToSaved} from "@/server/community/reading";
import { QueueState } from "@/components/reading-history";
import { Action } from "../member-controls";
import { Stream } from "../network";
import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { currentPublicProfile, AccountAccessError } from "@/server/auth/identity";
import { ownShelves } from "@/server/community/shelves";
import { ShelfBoundary, ShelfManager, ShelfItem } from "./shelf-controls";
import { savedPage } from "@/server/community/social";
import { CommunityError } from "@/server/community/errors";
import { PostInputError } from "@/lib/post-policy";
import { PostCard } from "../post-card";
import { RefreshFeed } from "../community-controls";
import { InteractionControls } from "../interaction-controls";

import type { Search } from "../feed-view";
import styles from "../community.module.css";
import shelfStyles from "./shelves.module.css";
export const metadata = { robots: { index: false, follow: false } };
export default async function Saved({ searchParams }: { searchParams: Search }) {
  const requestHeaders = await headers();
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    if (Array.isArray(value)) for (const item of value) query.append(key, item);
    else if (value !== undefined) query.set(key, value);
  }
  const read = query.get("read");
  query.delete("read");
  let result;
  let profile;
  let shelves;
  try {
    profile = await currentPublicProfile(requestHeaders);
    if (!profile) redirect("/onboarding");
    result = await savedPage(requestHeaders, query);
    shelves = await ownShelves(requestHeaders);
  } catch (error) {
    if ((error instanceof AccountAccessError || error instanceof CommunityError) && error.status === 401)
      redirect("/sign-in");
    if (error instanceof CommunityError && error.status === 403) redirect("/onboarding");
    if (error instanceof CommunityError && error.status === 404)
      return (
        <>
          <h1>Shelf unavailable</h1>
          <p>Return to your private saved collection.</p>
          <Link href="/saved">All Saved</Link>
        </>
      );
    if (error instanceof PostInputError)
      return (
        <>
          <h1>Refresh your saved posts.</h1>
          <Link href="/saved">Latest saved posts</Link>
        </>
      );
    throw error;
  }
  const filtered = result.entries.filter((e) =>
    read==="stories"?e.post?.format==="Story":read==="snippets"?e.post?.format==="Snippet":read === "done" ? e.post?.finished : read === "unread" ? e.post && !e.post.finished : true,
  );
  const changed = new Map((await changesToSaved(filtered.filter(e=>e.post).map(e=>e.id))).map(r=>[r.id,r.changed.toISOString()]));
  const filter = (status: string) => {
    const params = new URLSearchParams(query);
    params.delete("cursor");
    if (status) params.set("read", status);
    return "/saved?" + params;
  };
  return (
    <ShelfBoundary owner={profile.id}>
      <div className={shelfStyles.workspace}>
        <div className={styles.tools}>
          <h1 id="feed-heading" tabIndex={-1}>
            Reading Queue
          </h1>
          <RefreshFeed />
        </div>
        <p>Use private shelves to organize your reading.</p>
        <nav className={styles.tools} aria-label="Saved collections">
          <Link href="/saved" aria-current={!query.has("shelf") ? "page" : undefined}>
            All Saved
          </Link>
          {shelves.map((shelf) => (
            <Link
              key={shelf.id}
              href={`/saved?shelf=${shelf.id}`}
              aria-current={query.get("shelf") === shelf.id ? "page" : undefined}
            >
              {shelf.name}
            </Link>
          ))}
        </nav>
        <ShelfManager owner={profile.id} shelves={shelves} />
        {result.entries.length > 0 && (
          <nav className={styles.tools} aria-label="Reading status on this page">
            {[
              ["", "All"],
              ["unread", "Unread"],
              ["done", "Read"], ["stories","Stories"], ["snippets","Snippets"],
            ].map(([v, label]) => (
              <Link aria-current={(read ?? "") === v ? "page" : undefined} key={v} href={filter(v)}>
                {label}
              </Link>
            ))}
          </nav>
        )}
        {result.entries.length > 0 && !filtered.length && (
          <p>
            No matches on this page. <Link href={filter("")}>Show all</Link>
          </p>
        )}
        <ol className={styles.posts} aria-label="Saved posts">
          {filtered.map((entry) => (
            <li key={entry.id} className={styles.post}>
              {entry.post ? (
                <>
                  <QueueState id={entry.id} finished={!!entry.post.finished} updated={changed.get(entry.id)??entry.post.updatedAt}/>
                  <PostCard post={entry.post} viewer="member" profileId={profile.id} />
                  <Action
                    owner={profile.id}
                    label={entry.post.finished ? "Mark unread" : "Mark read"}
                    op={entry.post.finished ? "unfinish" : "finish"}
                    data={{ id: entry.id }}
                  />
                </>
              ) : (
                <>
                  <h2>Post unavailable</h2>
                  <p>The post was removed or its Room is unavailable.</p>
                  <InteractionControls
                    id={entry.id}
                    viewer="member"
                    liked={null}
                    saved={true}
                    likeCount={0}
                    unavailable
                  />
                </>
              )}
              <ShelfItem
                key={`${profile.id}:${entry.id}`}
                owner={profile.id}
                entry={entry}
                shelves={shelves}
              />
            </li>
          ))}
        </ol>
        {!result.entries.length && (
          <p>
            Nothing saved yet. Save a <Link href="/feed">discussion</Link> to read it later.
          </p>
        )}
        {result.nextCursor && (
          <Link
            rel="next"
            href={`/saved?${read === "done" || read === "unread" || read==="snippets" || read==="stories" ? "read=" + read + "&" : ""}limit=${query.get("limit") ?? "20"}&cursor=${encodeURIComponent(result.nextCursor)}${query.has("shelf") ? `&shelf=${query.get("shelf")}` : ""}`}
          >
            Earlier saves
          </Link>
        )}
        <details>
          <summary>Suggested reading</summary>
          <Stream options={{ format: "Editorial", limit: 5 }} />
        </details>
      </div>
    </ShelfBoundary>
  );
}
