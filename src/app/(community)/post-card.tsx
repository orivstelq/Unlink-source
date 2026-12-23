import { excerpt } from "@/lib/excerpt";
import { Avatar, Emblem } from "@/components/identity-mark";
import { Share, ReadMore } from "./feed-tools";
import { Relay } from "./member-controls";
import { CopyLink, MoreActions } from "./more-actions";
import { Prose } from "./prose";
import network from "./network.module.css";
import Link from "next/link";
import { StructuredContent } from "./structured-content";
import { PostImages } from "./post-images";
import { PostAttachments } from "./post-attachments";
import { InterviewContent } from "./interviews/experience";
import { INTERVIEW_OUTCOMES } from "@/lib/interview-policy";
import type { PublicPost } from "@/types/public";
import type { InteractionState } from "@/types/social";
import { InteractionControls } from "./interaction-controls";
import { PostActions } from "./post-actions";
import type { Viewer } from "./community-controls";
import styles from "./reading.module.css";
import { MessageCircle } from "lucide-react";
import { LocalTime } from "@/components/local-time";
export function PostCard({
  post,
  viewer,
  profileId,
  detail = false,
  canEdit = false,
  preview,
  formatShown = false,
  extraActions,
}: {
  post: PublicPost & InteractionState;
  viewer: Viewer;
  profileId?: string;
  detail?: boolean;
  canEdit?: boolean;
  preview?: React.ReactNode;
  formatShown?: boolean;
  extraActions?: React.ReactNode;
}) {
  return (
    <article data-post={post.id} data-saved={post.saved||undefined} data-discussion={detail?post.id:undefined} className={styles.card} aria-labelledby={`title-${post.id}`}>
      <header className={styles.byline}>
        <Link prefetch={false} href={"/u/" + post.author.username.toLowerCase()}>
          <Avatar size={30} name={post.author.username} />
          <strong>@{post.author.username}</strong>
        </Link>
        {detail && post.example && (
          <Link prefetch={false} href="/guidelines#library">
            Founding library
          </Link>
        )}
        {post.club ? (
          <Link prefetch={false} href={"/clubs/" + post.club}>
            <Emblem slug={post.club} size={16} />
            {post.club[0].toUpperCase() + post.club.slice(1)}
          </Link>
        ) : (
          <Link prefetch={false} href={"/rooms/" + post.room.slug}>
            {post.room.name}
          </Link>
        )}
        {!formatShown && post.format && !["Discussion", "Story"].includes(post.format) && (
          <span>{post.format}</span>
        )}
        <LocalTime value={post.createdAt} short />
      </header>
      {!detail && "loopState" in post && (post.loopState === "resolved" || post.loopState === "updated") && (
        <Link href={"/posts/" + post.id + "#outcome"}>
          {post.loopState === "resolved" ? "Resolved" : "Author update"}
        </Link>
      )}
      {!detail &&
        post.structured?.kind === "crossroads" &&
        post.structured.crossroads.followUp &&
        !("loopState" in post && post.loopState) && <Link href={"/posts/" + post.id}>Author follow-up</Link>}
      {post.deadline && (
        <small>
          {post.format === "Challenge" ? "Due" : "Review"} <LocalTime value={post.deadline} />
        </small>
      )}
      {detail ? (
        <h1 className={`${styles.title} ${styles.detailTitle}`} id="feed-heading" tabIndex={-1}>
          <span id={`title-${post.id}`}>{detail ? post.title : excerpt(post.title, 220)}</span>
        </h1>
      ) : (
        <h2 className={styles.title} id={`title-${post.id}`}>
          <Link prefetch={false} href={`/posts/${post.id}`}>
            {detail ? post.title : excerpt(post.title, 220)}
          </Link>
        </h2>
      )}
      {!post.interview && post.company && (
        <p>
          <Link prefetch={false} href={`/companies/${post.company.slug}`}>
            {post.company.name}
          </Link>{" "}
          · Community discussion, not verified company facts or employment.
        </p>
      )}
      {post.structured ? (
        detail ? (
          <StructuredContent content={post.structured} body={post.body} />
        ) : (
          <>
            <p className={styles.context}>
              {post.structured.kind === "field-note"
                ? "Field Note · Self-reported experience"
                : "Crossroads · Personal decision"}
              {post.structured.field ? ` · ${post.structured.field.name}` : ""}
            </p>
            <p className={styles.body}>{excerpt(post.body, 320)}</p>
          </>
        )
      ) : post.interview ? (
        detail ? (
          <InterviewContent experience={post.interview} narrative={post.body} company={post.company} />
        ) : (
          <>
            <p className={styles.context}>
              <Link prefetch={false} href="/interviews">
                Interview experience
              </Link>{" "}
              · Self-reported · {post.interview.roleTitle} · {INTERVIEW_OUTCOMES[post.interview.outcome]}
            </p>
            <p className={styles.body}>{excerpt(post.body, 280)}</p>
          </>
        )
      ) : !detail && post.body.length > 480 && post.format !== "Snippet" ? (
        <ReadMore text={post.body} />
      ) : (
        <Prose text={post.body} />
      )}
      {post.attachments ? (
        <PostAttachments attachments={post.attachments} eager={detail} />
      ) : (
        post.images && <PostImages images={post.images} eager={detail} />
      )}
      {preview}
      <div className={styles.actions}>
        <Link prefetch={false} href={"/posts/" + post.id + "#replies"}>
          <MessageCircle size={16} aria-hidden="true" />
          {post.replyCount ? (
            <>
              <span className={network.metric}>
                {post.replyCount} {post.replyCount === 1 ? "reply" : "replies"}
              </span>
            </>
          ) : (
            "Reply"
          )}
        </Link>
        <InteractionControls
          id={post.id}
          likeCount={post.likeCount}
          liked={post.liked}
          saved={post.saved}
          viewer={viewer}
          compact
        />
        <Share id={post.id} />
        <MoreActions>
          <CopyLink path={"/posts/" + post.id}/>
          {profileId && <Relay owner={profileId} id={post.id} relayed={post.relayed} />}
          {extraActions}
          <PostActions
            compact
            hasImages={!!post.images?.length}
            hasVideo={post.attachments?.some((m) => m.kind === "video")}
            postId={post.id}
            canDelete={profileId === post.author.id}
            viewer={viewer}
          />
        </MoreActions>
      </div>
      {post.editedAt && (
        <p className={styles.metadata}>
          Edited <LocalTime value={post.editedAt} />
        </p>
      )}
      {detail && canEdit && (
        <p>
          <Link
            prefetch={false}
            href={post.structured ? `/posts/${post.id}/edit` : `/interviews/${post.id}/edit`}
          >
            {post.structured
              ? post.structured.kind === "field-note"
                ? "Edit your Field Note"
                : "Edit your Crossroads"
              : "Edit your experience"}
          </Link>
          {post.structured?.kind === "crossroads" && (
            <>
              {" "}
              ·{" "}
              <Link prefetch={false} href={`/posts/${post.id}/edit#follow-up`}>
                {post.structured.crossroads.followUp ? "Edit or retract your Follow-Up" : "Add a Follow-Up"}
              </Link>
            </>
          )}
        </p>
      )}
    </article>
  );
}
