import {ReadingChoices} from "@/components/reading-choices";
import { replyPreviews, suggestions } from "@/server/community/recommendations";
import { varied } from "@/lib/recommendations";
import { excerpt } from "@/lib/excerpt";
import { PreviewReply } from "./preview-reply";
import Link from "next/link";
import { directory, member, selection, shares, type Network } from "@/server/community/network";
import { listPublicRooms } from "@/server/db/content";
import { runtimeDatabaseTarget } from "@/server/db/clients";
import { PostCard } from "./post-card";
import { Action } from "./member-controls";
import { LocalTime } from "@/components/local-time";
import s from "./network.module.css";
import reading from "./reading.module.css";

import { Rail } from "./feed-tools";
export async function ClubRail() {
  const clubs = await directory();
  return <Rail clubs={clubs.map(({ slug, name }) => ({ slug, name }))} />;
}
export async function Stream({ options }: { options: Parameters<typeof selection>[0] }) {
  const [{ viewer, profile }, posts] = await Promise.all([member(), selection(options)]);
  if (!posts.length) {
    const trending = options.view === "trending";
    const linked = options.view === "linked";
    const reads = trending
      ? varied(await suggestions(), Math.floor(new Date().getTime() / 86400000) + 9, 7)
      : [];
    return (
      <>
        <div className={reading.empty}>
          <p>
            {trending
              ? "Nothing's trending yet."
              : linked
                ? "Link people or clubs to see their posts here."
                : "No matching contributions yet."}
          </p>
          {linked ? <Link href="/clubs">Browse clubs</Link> : <Link href="/feed">Browse latest</Link>}
        </div>
        {!!reads.length && (
          <section className={s.section}>
            <h2>Worth reading</h2>
            <ReadingChoices limit={4} items={reads.map((r) => ({id:r.id,node:(
              <p key={r.id}>
                <Link href={"/posts/" + r.id}>
                  <strong>{excerpt(r.title)}</strong>
                </Link>
                <br />
                <span className={s.meta}>{excerpt(r.excerpt, 122)}</span>
              </p>
            )}))}/>
          </section>
        )}
      </>
    );
  }
  const previews = await replyPreviews(posts);
  return (
    <ol className={reading.feedList}>
      {posts.map((post) => (
        <li key={post.id}>
          <PostCard formatShown={!!options.format} post={post} viewer={viewer} profileId={profile?.id} preview={<PreviewReply id={post.id} previews={previews} />} />
        </li>
      ))}
    </ol>
  );
}
export async function Relays({ scope, subject }: { scope: string; subject: string }) {
  const rows = await shares(scope, subject);
  if (!rows.length) return null;
  return (
    <section className={s.section}>
      <h2>Relays</h2>
      {rows.map((r) => (
        <p key={r.id + r.by_name}>
          <Link href={"/u/" + r.by_name}>@{r.by_name}</Link> relayed{" "}
          <Link href={"/posts/" + r.id + (r.comment_id ? "#reply-" + r.comment_id : "")}>{r.title}</Link>
        </p>
      ))}
    </section>
  );
}
export function Quota({ state }: { state: Network }) {
  return (
    <span className={s.meta}>
      {state.left} of {state.limit} posts left in 24 hours
      {state.next && (
        <>
          {" "}
          · Next slot <LocalTime value={state.next} />
        </>
      )}
    </span>
  );
}
export async function Write({ club }: { club?: string }) {
  const { state, profile } = await member();
  if (!profile || !state) return null;
  const rooms = await listPublicRooms(runtimeDatabaseTarget());
  return (
    <details className={s.section}>
      <summary>Write {club ? "in this club" : "a project update, question or poll"}</summary>
      <Quota state={state} />
      <Action owner={profile.id} op="write" data={club ? { club } : {}} primary label="Post">
        <label>
          Format
          <select name="format">
            {[
              "Discussion",
              "Question",
              "Research",
              "Build log",
              "Peer review",
              "Poll",
              "Time capsule",
              ...(club ? ["Challenge"] : []),
            ].map((type) => (
              <option key={type}>{type}</option>
            ))}
          </select>
        </label>
        <label>
          Room
          <select name="room">
            {rooms.map((r) => (
              <option key={r.id} value={r.slug}>
                {r.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Discussion title
          <input required maxLength={150} name="title" />
        </label>
        <label>
          Text or Markdown. For polls, enter two to four choices on separate lines.
          <textarea required maxLength={5000} name="body" />
        </label>
        <label>
          Review date or challenge deadline (UTC)
          <input type="date" name="deadline" />
        </label>
        <Link href="/guidelines">Community guidelines</Link>
      </Action>
    </details>
  );
}
