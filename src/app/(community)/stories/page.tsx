import {Share} from "../feed-tools";
import { Avatar } from "@/components/identity-mark";
import { StoryReplies, CloseStories } from "./story-deck";
import { CopyLink, MoreActions } from "../more-actions";
import { Relay } from "../member-controls";
import Link from "next/link";
import { headers } from "next/headers";
import { STORY_CATEGORIES } from "@/lib/engagement-policy";
import { PostInputError } from "@/lib/post-policy";
import { AccountAccessError, currentPublicProfile } from "@/server/auth/identity";
import { storyPage } from "@/server/community/engagement";
import { withViewer } from "@/server/community/social";
import type { PublicProfile } from "@/types/public";
import type { Viewer } from "../community-controls";
import type { Search } from "../feed-view";
import { InteractionControls } from "../interaction-controls";
import { PostActions } from "../post-actions";
import styles from "../engagement.module.css";
import { StoryDeck, StoryCategory } from "./story-deck";

export const metadata = { title: "Stories · Unlink" };

export default async function Stories({ searchParams }: { searchParams: Search }) {
  let page;
  try {
    page = await storyPage(await searchParams);
  } catch (error) {
    if (!(error instanceof PostInputError)) throw error;
    return (
      <>
        <h1>Stories</h1>
        <p>
          {error.message} <Link href="/stories">Start with the latest stories</Link>.
        </p>
      </>
    );
  }
  const requestHeaders = await headers();
  let profile: PublicProfile | null = null;
  let viewer: Viewer = "unavailable";
  try {
    profile = await currentPublicProfile(requestHeaders);
    viewer = profile ? "member" : "onboarding";
  } catch (error) {
    if (error instanceof AccountAccessError && error.status === 401) viewer = "guest";
  }
  const posts = await withViewer(requestHeaders, page.posts);
  // Offset the founding batch from Latest without moving a live member's Story
  // or changing the pagination boundary.
  if(!page.category&&posts.length===6&&posts.every(p=>p.example))posts.push(...posts.splice(0,3));
  // Permute only within the returned batch. Leave member slots and cursors intact.
  for(let i=1;i<posts.length;i++){
    const last=posts[i-1];
    if(!posts[i].example)continue;
    const cost=(p:typeof last)=>Number(p.author.id===last.author.id)*12+
     Number(!!last.club&&last.club===p.club)*8+
     Number(last.storyCategory===p.storyCategory)*3+
     Number(p.body.slice(0,6).toLowerCase()===last.body.slice(0,6).toLowerCase())*5+
     Number(p.body.endsWith("?")&&last.body.endsWith("?"))*2;
    let best=i;
    for(let j=i+1;j<posts.length;j++)if(posts[j].example&&cost(posts[j])<cost(posts[best]))best=j;
    [posts[i],posts[best]]=[posts[best],posts[i]];
  }
  const filters = page.category ? `category=${page.category}&` : "";
  return (
    <div className={styles.reader}>
      <div className={styles.header}>
        <h1 id="feed-heading" tabIndex={-1}>
          Stories
        </h1>
        <CloseStories />
        <StoryCategory current={page.category ?? ""} />
        {viewer === "member" && (
          <Link className={styles.button} href="/stories/new" aria-label="Write a story" prefetch={false}>
            Write
          </Link>
        )}
      </div>

      {posts.length ? (
        <>
          <StoryDeck owner={profile?.id} category={page.category ?? null} key={`${page.category}:${posts.map((story) => story.id).join(",")}`}>
            {posts.map((post) => (
              <article
                data-length={
                  post.body.length > 540
                    ? "long"
                    : post.body.trim().endsWith("?")
                      ? "question"
                      : post.body.length < 120
                        ? "short"
                        : post.body.length < 300
                          ? "paragraph"
                          : "medium"
                }
                data-kind={post.storyCategory}
                data-story={post.id}
                key={post.id}
                aria-labelledby={`story-${post.id}`}
              >
                <p className={styles.label}>{post.example&&"Founding Story · "}{STORY_CATEGORIES[post.storyCategory]}</p>
                <h2 id={`story-${post.id}`} tabIndex={-1}>
                  {post.title}
                </h2>
                <p className={styles.author}>
                  <Avatar size={25} name={post.author.username} />
                  <Link href={`/u/${post.author.username.toLowerCase()}`}>@{post.author.username}</Link>·{" "}
                  {post.club?<Link href={"/clubs/"+post.club}>Explore {post.club[0].toUpperCase()+post.club.slice(1)}</Link>:<Link href={`/rooms/${post.room.slug}`}>{post.room.name}</Link>}
                </p>
                <p className={styles.storyBody}>{post.body}</p>
                <div className={styles.storyActions}>
                  <StoryReplies key={post.id+":"+profile?.id+":"+post.replyCount} id={post.id} owner={profile?.id} initialCount={post.replyCount}/><Share id={post.id}/>
                  <InteractionControls
                    id={post.id}
                    viewer={viewer}
                    likeCount={post.likeCount}
                    liked={post.liked}
                    saved={post.saved}
                    compact
                  />
                  <MoreActions label="More story actions">
                    <CopyLink path={"/posts/"+post.id}/>
                    {profile && <Relay owner={profile.id} id={post.id} relayed={post.relayed}/>}
                    <PostActions postId={post.id} viewer={viewer} canDelete={profile?.id === post.author.id} compact/>
                  </MoreActions>
                </div>
              </article>
            ))}
          </StoryDeck>
          <div className={styles.more}>
            {page.next ? (
              <Link
                className={styles.button}
                href={`/stories?${filters}cursor=${encodeURIComponent(page.next)}`}
              >
                Older stories
              </Link>
            ) : (
              <p className={styles.muted}>You’ve reached the end of this collection.</p>
            )}
            {viewer === "guest" && <Link href="/sign-in">Sign in to post</Link>}
          </div>
        </>
      ) : (
        <p>
          {page.category ? "No stories in this category yet." : "No stories have been shared yet."}{" "}
          {page.category ? (
            <Link href="/stories"> See all Stories</Link>
          ) : (
            viewer === "guest" && <Link href="/sign-in">Sign in to post</Link>
          )}
        </p>
      )}
    </div>
  );
}
