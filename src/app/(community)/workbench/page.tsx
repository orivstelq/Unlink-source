import {excerpt} from "@/lib/excerpt";
import { requests } from "@/server/community/contributions";
import dynamic from "next/dynamic";
import Link from "next/link";
import { member } from "@/server/community/network";
import { listPublicRooms } from "@/server/db/content";
import { runtimeDatabaseTarget } from "@/server/db/clients";
import { Quota, Stream } from "../network";
import s from "../network.module.css";
const Editor = dynamic(() => import("./editor").then((m) => m.Editor));
export default async function Workbench() {
  const [{ state, profile }, rooms, open] = await Promise.all([
    member(),
    listPublicRooms(runtimeDatabaseTarget()),
    requests(),
  ]);
  return (
    <>
      <h1>Workbench</h1>
      <p>
        <Link href={profile ? "/feed?compose=peer-review#compose-heading" : "/sign-in"}>
          Request peer review
        </Link>{" · "}
        <Link href={profile ? "/feed?view=review" : "/sign-in"}>Blind Review</Link>
      </p>
      <details className={s.section}>
        <summary>New snippet or draft</summary><p>Choose Text for an abstract, writing draft or design proposal. Reviewers here can see your username.</p>
        {state ? <Quota state={state} /> : <Link href="/sign-in">Sign in to post</Link>}
        <Editor
          key={profile?.id ?? "guest"}
          owner={profile?.id}
          rooms={rooms.map((r) => r.slug)}
          clubs={Object.keys(state?.roles ?? {}).filter((k) =>
            ["captain", "member", "deputy"].includes(state!.roles[k]),
          )}
        />
      </details>
      {open.length > 0 && (
        <section className={s.section}>
          <h2>Review requests</h2>
          {open.map((r) => (
            <article key={r.id}>
              <Link href={"/posts/" + r.id + "#feedback"}>
                {excerpt(r.title)} · Revision {r.revision}
              </Link>
              <p>{excerpt(r.prompt,220)}</p>
            </article>
          ))}
        </section>
      )}
      <h2>Snippets</h2>
      <Stream options={{ format: "Snippet", limit: 50 }} />
    </>
  );
}
