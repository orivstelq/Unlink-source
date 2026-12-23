import {ReadingChoices} from "@/components/reading-choices";
import {excerpt} from "@/lib/excerpt";
import Link from "next/link";
import { Challenge } from "./challenges";
import { Feedback } from "./workbench/feedback";
import { LocalTime } from "@/components/local-time";
import { publicDb } from "@/server/community/network";
import type { PublicPost } from "@/types/public";
import { Action } from "./member-controls";
import { Editor } from "./workbench/editor";
import { Prose } from "./prose";
import s from "./network.module.css";
export async function Related({ post, owner }: { post: PublicPost; owner?: string }) {
  const db = await publicDb();
  const extras =
    post.format === "Poll" || post.format === "Snippet"
      ? (
          await db.$queryRaw<
            { data: { times: string[]; versions: string[]; votes: Record<string, number> } }[]
          >`SELECT community.post_extras(${post.id}::uuid) data`
        )[0]?.data
      : null;

  return (
    <>
      {post.format === "Poll" && extras && (
        <section className={s.section}>
          <h2>Poll</h2>
          {post.body.split("\n").map((choice, i) => (
            <div key={i} className={s.row}>
              {owner ? (
                <Action
                  owner={owner}
                  op="vote"
                  label={choice}
                  data={{ id: post.id, choice: String(i + 1) }}
                />
              ) : (
                choice
              )}
              <span className={s.metric}>{extras.votes[i + 1] ?? 0} votes</span>
            </div>
          ))}
        </section>
      )}
      {post.format === "Snippet" && extras && (
        <>
          {owner === post.author.id && (
            <details className={s.section}>
              <summary>Edit in Workbench</summary>
              <Editor owner={owner} post={post.id} source={post} versions={extras.versions} />
            </details>
          )}
          <Feedback
            owner={owner}
            id={post.id}
            self={owner === post.author.id}
            author={post.author.username}
            versions={[...extras.versions, post.body]}
            times={extras.times}
          />
          {extras.versions.map((v, i) => (
            <details id={"revision-"+(i+1)} key={i} className={s.toggle}>
              <summary>Revision {i + 1}</summary><span id={"revision-"+(i+1)+"-source"} tabIndex={-1}/>
              <p>
                <a href={"#revision-"+(i+1)+"-source"}>Revision link</a> · @{post.author.username} ·{" "}
                {extras.times[i] ? <LocalTime value={extras.times[i]} /> : "Date unavailable"}
              </p>
              <Prose text={v} />
            </details>
          ))}
        </>
      )}
      {post.format === "Time capsule" && post.deadline && (
        <p>
          {Date.parse(post.deadline) <= new Date().getTime()
            ? "Review date reached. Add a follow-up in the discussion."
            : "This prediction is public. Return on the review date to compare notes."}
        </p>
      )}
      {post.format === "Build log" && (
        <p>
          Record progress as replies in this thread.{" "}
          <Link href="/feed?view=projects">Browse other build logs</Link>
        </p>
      )}
      {post.format === "Challenge" && <Challenge id={post.id} author={post.author.id} />}
    </>
  );
}

import { suggestions } from "@/server/community/recommendations";
import { diverse, perspective } from "@/lib/recommendations";
import { Surprise } from "./surprise";
export async function KeepReading({ post, surprise }: { post: PublicPost; surprise: boolean }) {
  const candidates = await suggestions(post);
  const across=perspective({...post,username:post.author.username},candidates);
  const rows=candidates.filter(p=>p.id!==across?.match.id);
  const leading=diverse(rows,post.author.username,post.club);
  const related = [...leading,...rows.filter(r=>!leading.some(p=>p.username===r.username)&&r.username!==post.author.username).slice(0,2)];
  if (!related.length && !across) return null;
  return (
    <section className={s.section} id="related">
      {across&&<><h2>Another perspective</h2>
        <p><span className={s.meta}>{across.why}</span><br/>
        <Link prefetch={false} href={"/posts/"+across.match.id}>{excerpt(across.match.title)}</Link></p></>}
      {!!related.length&&<h2>Keep reading</h2>}
      <ReadingChoices key={"related:"+post.id} limit={across?2:3} items={related.map((p)=>({id:p.id,node:(
        <p key={p.id}>
          <Link prefetch={false} href={"/posts/" + p.id}>
            <strong>{excerpt(p.title)}</strong>
          </Link>
          <br />
          <span className={s.meta}>
            {excerpt(p.excerpt,122)}
          </span>
        </p>
      )}))}/>
      {surprise && (
        <Surprise
          key={"surprise:"+post.id}
          current={post.id}
          items={rows.map(({ id, interest }) => ({ id, interest }))}
        />
      )}
    </section>
  );
}
