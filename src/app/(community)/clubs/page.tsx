import {excerpt} from "@/lib/excerpt";
import Link from "next/link";
import { DirectoryView } from "./directory-view";
import { Emblem } from "@/components/identity-mark";
import { directory, member, clubHighlights } from "@/server/community/network";
import { Action } from "../member-controls";
import s from "../network.module.css";
export const metadata = { title: "Clubs · Unlink" };
export default async function Clubs() {
  const [clubs, { profile, state }, highlights] = await Promise.all([
    directory(),
    member(),
    clubHighlights(),
  ]);
  return (
    <>
      <h1>Clubs</h1>
      <p>Join one club as a member. Link with others to follow their posts.</p>
      {profile && (
        <details className={s.toggle}>
          <summary>Start a club</summary>
          <Action owner={profile.id} op="create" label="Create club" primary>
            <label>
              Name
              <input name="title" required minLength={2} maxLength={60} />
            </label>
            <label>
              Club address
              <input name="club" pattern="[a-z][a-z0-9\-]{1,39}" required />
            </label>
            <label>
              Interests
              <input name="interests" maxLength={200} required />
            </label>
            <label>
              Description
              <textarea name="body" maxLength={500} required />
            </label>
          </Action>
        </details>
      )}
      <DirectoryView><div className={s.grid}>
        {clubs.map((c) => {
          const linked = state?.clubs.includes(c.slug);
          return (
            <article key={c.slug}>
              <h2>
                <Link href={"/clubs/" + c.slug}>
                  <Emblem size={40} slug={c.slug} />
                  {c.name}
                </Link>
              </h2>
              <div><p className={s.meta}>{c.interests}</p>
              <p data-detail>{c.description}</p>
              <div className={s.highlights}>
                {highlights
                  .filter((h) => h.slug === c.slug)
                  .map((h) => (
                    <Link key={h.id} href={"/posts/" + h.id}>
                      <small>{h.challenge ? "Challenge" : "Latest"}</small>
                      {excerpt(h.title)}
                    </Link>
                  ))}
              </div>
              </div><div className={s.row}>
                <span className={s.metric}>
                  {c.members.length} / {c.capacity} members
                </span>
                {profile &&
                  !state?.roles[c.slug] &&
                  c.members.length < c.capacity &&
                  c.admission !== "invite" && (
                    <Action
                      op="join"
                      owner={profile.id}
                      data={{ club: c.slug }}
                      label={
                        c.admission === "apply" ? "Apply" : c.members.length ? "Join" : "Join as captain"
                      }
                    />
                  )}
                {state?.roles[c.slug] && <strong>{state.roles[c.slug]}</strong>}
                <Link className={s.viewClub} href={"/clubs/" + c.slug}>View club</Link>
                {profile && (
                  <Action
                    owner={profile.id}
                    op={linked ? "unfollow" : "follow"}
                    label={linked ? "Unlink" : "Link"}
                    data={{ club: c.slug }}
                  />
                )}
              </div>
            </article>
          );
        })}
      </div>
      </DirectoryView>{!clubs.length && <p>No public clubs yet.</p>}
    </>
  );
}
