import Link from "next/link";
import { moderatorHeaders } from "../access";
import { currentIdentity, currentPublicProfile } from "@/server/auth/identity";
import { getModerationDatabase, runtimeDatabaseTarget } from "@/server/db/clients";
import { directory } from "@/server/community/network";
import type { Draft } from "@/server/community/contributions";
import { LocalTime } from "@/components/local-time";
import { Action } from "../../member-controls";
import s from "../../network.module.css";

export default async function Schedule() {
  const h = await moderatorHeaders();
  const { sessionId } = await currentIdentity(h);
  const owner = (await currentPublicProfile(h))!.id;
  const db = await getModerationDatabase(runtimeDatabaseTarget());
  const [{ drafts }] = await db.$queryRaw<
    { drafts: Draft[] }[]
  >`SELECT community.manage_brief(${sessionId}::uuid,'list','{}'::jsonb) AS drafts`;
  const clubs = await directory();
  return (
    <>
      <Link href="/moderation">Moderation</Link>
      <h1>Weekly publishing</h1>
      <p>Publications appear under your profile and count toward your posting limit.</p>
      {["weekly", "challenge"].map((kind) => (
        <details key={kind} className={s.toggle}>
          <summary>{kind === "weekly" ? "New Weekly Question" : "New club challenge"}</summary>
          <Action owner={owner} op="draft" label="Save draft" data={{ kind }}>
            <label>
              Title
              <input name="title" required minLength={3} maxLength={140} />
            </label>
            <label>
              Description
              <textarea name="description" minLength={5} maxLength={1600} required />
            </label>
            {kind === "weekly" ? (
              <>
                <label>
                  Week of (Monday UTC)
                  <input name="starts" type="date" required />
                </label>
                <label>
                  <input type="checkbox" name="homepage" /> Feature on Home
                </label>
              </>
            ) : (
              <>
                <label>
                  Objective
                  <textarea name="objective" maxLength={400} required />
                </label>
                <label>
                  Submission requirements
                  <textarea name="requirements" maxLength={400} required />
                </label>
                <label>
                  Participating clubs, separated by commas
                  <input name="clubs" required />
                </label>
                <small>{clubs.map((c) => c.slug).join(", ")}</small>
                <label>
                  Opens (local time)
                  <input type="datetime-local" name="starts" required />
                </label>
                <label>
                  Deadline (local time)
                  <input type="datetime-local" name="deadline" required />
                </label>
              </>
            )}
          </Action>
        </details>
      ))}
      <h2>Your schedule</h2>
      {drafts.map((d) => (
        <section className={s.section} key={d.id + ":" + d.version}>
          <small>
            {d.withdrawn
              ? "Withdrawn"
              : d.archived
                ? "Archived"
                : d.completed
                  ? "Completed"
                  : d.post
                    ? d.kind === "weekly" && Date.parse(d.starts) > new Date().getTime()
                      ? "Scheduled"
                      : "Published"
                    : "Draft preview"}{" "}
            · <LocalTime value={d.starts} />
          </small>
          <h3>{d.title}</h3>
          <p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{d.description}</p>{d.kind==="weekly"&&!d.withdrawn&&<small>{d.homepage?"Featured on Home":"Weekly Question only"} · Week starts {d.starts.slice(0,10)} UTC</small>}
          {d.kind === "challenge" && (
            <>
              <p>{d.objective}</p>
              <p>{d.requirements}</p>
              <p>
                {d.clubs.join(", ")} · Due <LocalTime value={d.deadline} />
              </p>
            </>
          )}
          {!d.withdrawn && (
            <>
              {d.kind === "weekly" && (!d.post || Date.parse(d.starts) > new Date().getTime()) && (
                <details className={s.toggle}>
                  <summary>{d.post ? "Edit schedule" : "Edit draft"}</summary>
                  <Action
                    owner={owner}
                    op="edit-week"
                    label="Save changes"
                    data={{ id: d.id, version: String(d.version) }}
                  >
                    <label>
                      Title
                      <input required name="title" minLength={3} maxLength={140} defaultValue={d.title} />
                    </label>
                    <label>
                      Description
                      <textarea
                        required
                        name="description"
                        minLength={5}
                        maxLength={1600}
                        defaultValue={d.description}
                      />
                    </label>
                    <label>
                      Week of (Monday UTC)
                      <input
                        required
                        name="starts"
                        type="date"
                        defaultValue={new Date(d.starts).toISOString().slice(0, 10)}
                      />
                    </label>
                    <label>
                      <input type="checkbox" name="homepage" defaultChecked={d.homepage} /> Feature on Home
                    </label>
                    <small>
                      Opens Monday at 00:00 UTC for the selected week. A scheduled question can only move to a
                      future week.
                    </small>
                  </Action>
                </details>
              )}
              {!d.post ? (
                <Action
                  primary
                  owner={owner}
                  op="publish"
                  label="Publish"
                  data={{ id: d.id, version: String(d.version) }}
                />
              ) : (
                <>
                  {(d.kind === "challenge" || Date.parse(d.starts) <= new Date().getTime()) && (
                    <Link href={"/posts/" + d.post}>View discussion</Link>
                  )}
                  {d.kind === "challenge" &&
                    Date.parse(d.deadline) <= new Date().getTime() &&
                    !d.completed && (
                      <Action owner={owner} op="complete" label="Complete challenge" data={{ id: d.id }}>
                        <label>
                          Outcome
                          <textarea required name="outcome" minLength={10} maxLength={600} />
                        </label>
                        <small>
                          Moderate invalid submissions before closing. Visible entries receive completion
                          credit.
                        </small>
                      </Action>
                    )}
                  {d.completed && !d.archived && (
                    <Action owner={owner} op="archive" label="Archive" data={{ id: d.id }} />
                  )}
                </>
              )}
              <Action
                owner={owner}
                op="withdraw"
                label="Withdraw"
                data={{ id: d.id, version: String(d.version) }}
              />
            </>
          )}
        </section>
      ))}
    </>
  );
}
