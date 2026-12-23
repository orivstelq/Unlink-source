import { Returning } from "./notifications/returning";
import {PreviewReply} from "./preview-reply";
import { ReadingHistory, SinceVisit } from "@/components/reading-history";
import { Relays } from "./network";
import { FeedNav } from "./feed-nav";
import { RevealTeaser } from "./weekly-reveal/teaser";
import {replyPreviews} from "@/server/community/recommendations";
import { Fresh } from "./feed-tools";
import { member } from "@/server/community/network";
import { videosAvailable } from "@/server/media/videos";
import { mediaAvailable } from "@/server/media/uploads";
import Link from "next/link";
import { headers } from "next/headers";
import { PostInputError } from "@/lib/post-policy";
import { parsePostFeedQuery } from "@/lib/feed-policy";

import { runtimeDatabaseTarget } from "@/server/db/clients";
import { getPublicFeed, listPublicRooms } from "@/server/db/content";
import { PostCard } from "./post-card";

import { withViewer } from "@/server/community/social";
import type { PublicRoom } from "@/types/public";
import { PostComposer } from "./community-controls";
import styles from "./community.module.css";
import reading from "./reading.module.css";
export type Search = Promise<Record<string, string | string[] | undefined>>;
export async function FeedView({ searchParams, room }: { searchParams: Search; room?: PublicRoom }) {
  const basePath = room ? `/rooms/${room.slug}` : "/feed";
  const search = await searchParams;
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) {
    if (Array.isArray(value)) for (const item of value) query.append(key, item);
    else if (value !== undefined) query.set(key, value);
  }
  const compose =
    !room &&
    query.getAll("compose").length === 1 &&
    ["post", "peer-review"].includes(query.get("compose") ?? "")
      ? query.get("compose")
      : null;
  if (compose) query.delete("compose");
  let options;
  try {
    options = parsePostFeedQuery(query, room?.slug ?? "all");
  } catch (error) {
    if (!(error instanceof PostInputError)) throw error;
    return (
      <>
        <h1>Start with a fresh feed.</h1>
        <p>{error.message}</p>
        <Link href={basePath}>Back to the latest posts</Link>
      </>
    );
  }
  const target = runtimeDatabaseTarget();
  const [feed, rooms] = await Promise.all([
    getPublicFeed({...options,showOutcomes:true}, target, room?.slug),
    listPublicRooms(target),
  ]);
  const { profile, viewer, state } = await member();
  const requestHeaders = await headers();
  const previews=await replyPreviews(feed.posts);
  return (
    <div className={reading.feed}>
      {room ? (
        <>
          <nav className={reading.breadcrumb} aria-label="Room navigation">
            <Link href="/rooms">Rooms</Link> / {room.name}
          </nav>
          <h1 className={reading.pageTitle} id="feed-heading" tabIndex={-1}>
            {room.name}
          </h1>
          <p className={reading.description}>{room.description}</p>
          {room.rules && (
            <details>
              <summary>Room rules</summary>
              <p className={reading.description}>{room.rules}</p>
            </details>
          )}
          <nav aria-label="Post format" className={reading.formatFilters}>
            <Link href={basePath} aria-current={!options.format ? "page" : undefined}>
              All posts
            </Link>
            <Link href={basePath + "?format=field-note"}>Field Notes</Link>
            <Link href={basePath + "?format=crossroads"}>Crossroads</Link>
          </nav>
        </>
      ) : (
        <>
          <h1 className="visually-hidden" id="feed-heading" tabIndex={-1}>
            Feed
          </h1>
          <FeedNav rail={!options.cursor} />
        </>
      )}
      {(options.format || options.cursor) && (
        <p>
          {options.format === "field-note" ? "Field Notes" : options.format ? "Crossroads" : "Earlier posts"}{" "}
          · <Link href={basePath}>Reset to latest</Link>
        </p>
      )}
      {!room && !options.cursor && !options.format && (
        <>
          {profile&&<Returning compact/>}
          <ReadingHistory />
          <SinceVisit posts={feed.posts.map((p) => p.id)} />
        </>
      )}
      {viewer !== "guest" && (
        <PostComposer
          key={`${basePath}:${profile?.id ?? viewer}:${compose==="peer-review"?"peer-review":"post"}`}
          startOpen={Boolean(compose)}
          initialFormat={compose === "peer-review" ? "Peer review" : "Discussion"}
          videoEnabled={videosAvailable()}
          mediaEnabled={mediaAvailable()}
          state={state ?? undefined}
          profileId={profile?.id}
          rooms={rooms}
          selected={room?.slug}
          viewer={viewer}
          basePath={basePath}
        />
      )}
      {profile && !room && !options.cursor && !options.format && (
        <RevealTeaser requestHeaders={requestHeaders} />
      )}
      {!room && !options.cursor && !options.format && feed.posts[0] && (
        <Fresh first={feed.posts[0].id} createdAt={feed.posts[0].createdAt} />
      )}
      {room && <Relays scope="room" subject={room.slug} />}
      {feed.posts.length ? (
        <ol className={reading.feedList} aria-label="Community posts">
          {(await withViewer(requestHeaders, feed.posts)).map((post) => (
            <li key={post.id} id={`post-${post.id}`}>
              <PostCard post={post} viewer={viewer} profileId={profile?.id} preview={<PreviewReply id={post.id} previews={previews} />} />
            </li>
          ))}
        </ol>
      ) : (
        <div className={reading.empty}>
          <p>{options.cursor ? "You’re caught up." : "No posts yet."}</p>
          {!options.cursor && !room && <Link href="/rooms">Browse Rooms</Link>}
        </div>
      )}
      {feed.posts.some(p=>p.example)&&<small><Link href="/guidelines#library">About the founding library</Link></small>}
      {!feed.nextCursor && !!feed.posts.length && (
        <p className={reading.description}>You’re caught up.</p>
      )}
      {feed.nextCursor && (
        <div className={styles.tools}>
          <Link
            rel="next"
            href={`${basePath}?limit=${options.limit}&cursor=${encodeURIComponent(feed.nextCursor)}${options.format ? `&format=${options.format}` : ""}`}
          >
            Older posts
          </Link>
        </div>
      )}
    </div>
  );
}
