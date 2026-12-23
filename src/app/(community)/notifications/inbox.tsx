"use client";
import {excerpt} from "@/lib/excerpt";

import Link from "next/link";
import { usePrivateFields } from "@/components/private-field-resource";
import { DISCUSSION_CONTEXT, LOOP_LABELS, type DiscussionNotice } from "@/lib/discussion-policy";
import { LocalTime } from "@/components/local-time";
import { MarkDiscussionRead } from "../discussion-controls";
import styles from "../discussion.module.css";
import controls from "../engagement.module.css";

export function Inbox({ profileId }: { profileId: string }) {
  const inbox = usePrivateFields<{items: DiscussionNotice[]}>("/api/me/notifications", DISCUSSION_CONTEXT);
  if (inbox.error) return <div role="alert">
    <p>{inbox.error}</p><button className={controls.button} onClick={() => void inbox.refresh()}>Reload activity</button>
  </div>;
  if (!inbox.data) return <p role="status">Loading activity…</p>;
  if (!inbox.data.items.length) return <p>No author updates yet. Link a discussion to follow its outcome. <Link href="/explore?view=pending">Find open discussions</Link>.</p>;
  return <ol className={styles.list} aria-label="Discussion updates" aria-busy={inbox.loading}>
    {inbox.data.items.map(item => <li key={item.postId} data-unread={item.unread}>
      <h2><Link href={`/posts/${item.postId}#outcome`}>{excerpt(item.title)}</Link></h2>
      <p className={styles.meta}>{item.unread ? "Unread · " : ""}{LOOP_LABELS[item.state]} · <LocalTime value={item.updatedAt} /></p>
      <MarkDiscussionRead key={`${profileId}:${item.version}`} id={item.postId} profileId={profileId} version={item.version} unread={item.unread} onRead={inbox.refresh}/>
    </li>)}
  </ol>;
}
