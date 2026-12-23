import Link from "next/link";
import { briefs, reviews } from "@/server/community/contributions";
import { LocalTime } from "@/components/local-time";
import { member } from "@/server/community/network";
import { Action } from "./member-controls";
import s from "./network.module.css";
export async function ClubChallenges({ club }: { club: string }) {
  const events = (await briefs()).filter((b) => b.kind === "challenge" && b.clubs.includes(club));
  if (!events.length) return null;
  return (
    <section className={s.section}>
      <h2>Club challenges</h2>
      {events.map((b) => (
        <p key={b.post}>
          <Link href={"/posts/" + b.post}>{b.title}</Link> · {b.state}
          {b.outcome && " · " + b.outcome}
        </p>
      ))}
    </section>
  );
}
export async function Challenge({ id, author }: { id: string; author: string }) {
  const brief = (await briefs()).find((b) => b.post === id);
  if (!brief) return <p>Share your attempt in a reply.</p>;
  const [{ profile, state }, entries] = await Promise.all([member(), reviews(id)]);
  const eligible =
    profile &&
    profile.id !== author &&
    brief.clubs.some((k) => ["captain", "deputy", "member"].includes(state?.roles[k] ?? ""));
  return (
    <section className={s.section}>
      <h2>{brief.state}</h2>
      <p>{brief.objective}</p>
      <p>{brief.requirements}</p>
      <p>
        Opens <LocalTime value={brief.starts} />
      </p>
      <div className={s.row}>
        Open to members of{" "}
        {brief.clubs.map((k) => (
          <Link href={"/clubs/" + k} key={k}>
            {k}
          </Link>
        ))}
      </div>
      {eligible && !entries.some((entry) => entry.own) && brief.state === "Open" && (
        <Action op="entry" data={{ id }} owner={profile.id} label="Submit entry">
          <label>
            Your submission
            <textarea name="body" required minLength={60} maxLength={2000} />
          </label>
          <small>One public submission per person. Include any project links or code in your reply.</small>
        </Action>
      )}
      {entries.some(e=>e.own)&&<p>Your entry is in. <a href={"#reply-"+entries.find(e=>e.own)?.reply}>Read your submission</a></p>}
      {brief.outcome && (
        <>
          <h3>Outcome</h3>
          <p>{brief.outcome}</p>
        </>
      )}
      {entries.length > 0 && <h3>Submissions</h3>}
      {entries.map((entry, i) => (
        <details key={entry.reply} className={s.toggle}>
          <summary>Submission {i + 1}</summary>
          <p style={{ whiteSpace: "pre-wrap" }}>{entry.body}</p>
          {profile && !entry.own && brief.state === "Review" && (
            <Action owner={profile.id} op="assess" data={{ reply: entry.reply }} label="Publish review">
              <label>
                Review this public entry
                <textarea name="body" minLength={60} maxLength={2000} required />
              </label>
              <small>One public review per entry. The discussion shows the author.</small>
            </Action>
          )}
          <Link href={"#reply-" + entry.reply}>See author and discussion</Link>
        </details>
      ))}
    </section>
  );
}
