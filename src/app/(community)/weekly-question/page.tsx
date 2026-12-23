import Link from "next/link";
import {excerpt} from "@/lib/excerpt";
import {getPublicPost} from "@/server/db/content";
import {runtimeDatabaseTarget} from "@/server/db/clients";
import { briefs } from "@/server/community/contributions";
import { LocalTime } from "@/components/local-time";
import s from "../network.module.css";
export const metadata = { title: "Weekly Question · Unlink" };
export default async function Questions() {
  const rows = (await briefs()).filter((b) => b.kind === "weekly");
  const current = rows.find((b) => b.state === "Open");
  const post=current?await getPublicPost(current.post,runtimeDatabaseTarget()):null;
  const previous = rows.filter((b) => b !== current);
  return (
    <>
      <h1>Weekly Question</h1>
      {current ? (
        <section className={s.section}>
          <h2>
            <Link href={"/posts/" + current.post}>{current.title}</Link>
          </h2>
          {post&&<p>{excerpt(post.body,320)}</p>}
          <Link href={"/posts/" + current.post + "#replies"}>Write a response</Link>
          {!!current.count && (
            <p>
              {current.count} {current.count === 1 ? "reply" : "replies"}
            </p>
          )}
        </section>
      ) : (
        <p>
          No question this week. <Link href="/feed?view=unanswered">Browse open questions</Link>
        </p>
      )}
      {!!previous.length && (
        <>
          <h2>Previous questions</h2>
          {previous.map((b) => (
            <p key={b.post}>
              <LocalTime value={b.starts} short /> · <Link href={"/posts/" + b.post}>{b.title}</Link>{b.count>0&&" · "+b.count+(b.count===1?" reply":" replies")}{b.outcome&&<small> · {excerpt(b.outcome,100)}</small>}
            </p>
          ))}
        </>
      )}
    </>
  );
}
