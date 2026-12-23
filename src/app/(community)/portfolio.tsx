import { Showcase } from "./showcase";
import { recap } from "@/server/community/contributions";
import Link from "next/link";
import { countLabel } from "@/lib/count-label";
import { member, directory, scores, publicDb } from "@/server/community/network";
import type { PublicProfileDetails } from "@/types/discovery";
import { Action } from "./member-controls";
import { Emblem } from "@/components/identity-mark";
import { Calendar } from "./calendar";
import { Relays } from "./network";
import s from "./network.module.css";

const fields = {
  focus: "Currently working on",
  ask: "Ask me about",
  figuring_out: "Currently figuring out",
  collaboration: "Collaboration availability",
  interests: "Interests",
  skills: "Skills",
  projects: "Projects",
  research: "Research publications",
  achievements: "Achievements, certifications and milestones",
  honors: "Honors",
  github: "GitHub",
  orcid: "ORCID",
  website: "Website",
  professional: "Professional link",
};
export async function Portfolio({ person }: { person: PublicProfileDetails }) {
  const { profile, state } = await member();
  const db = await publicDb();
  const [clubs, history, board, current, previous] = await Promise.all([
    directory(),
    db.$queryRaw<{ day: string; n: number }[]>`
 SELECT (created_at AT TIME ZONE 'UTC')::date::text AS day,count(*)::int n FROM community.posts
 WHERE profile_id=${person.id}::uuid AND (NOT is_reply OR length(body)>=60)
 GROUP BY 1 ORDER BY 1 DESC LIMIT 3650`,
    person.example ? [] : scores("all"),
    profile?.id === person.id ? scores("week") : [],
    profile?.id === person.id ? scores("previous") : [],
  ]);
  const affiliation = clubs.find(
    (c) => c.members.some((m) => m.name === person.username) || person.affiliation === c.slug,
  );
  const score = board.find((p) => p.username === person.username);
  const self = profile?.id === person.id;
  const referral = self && state ? (await recap(7)).referral : null;
  const thisWeek = current.find((p) => p.username === person.username);
  const lastWeek = previous.find((p) => p.username === person.username);
  const linked = state?.linked.includes(person.username),
    blocked = state?.blocked.includes(person.username);
  const data = { name: person.username };
  const values = person.portfolio ?? {};
  return (
    <>
      <div className={s.row}>
        {affiliation && (
          <Link href={"/clubs/" + affiliation.slug}>
            <Emblem size={22} slug={affiliation.slug} /> {affiliation.name}
            {person.example ? " · Contributor" : ""}
          </Link>
        )}
        {score && (
          <span className={s.metric}>
            {countLabel(score.credits, "Credit")} · {countLabel(score.signals, "eligible Signal")} ·{" "}
            <Link href="/standings">Standings</Link>
          </span>
        )}
        {profile && state && !self && !person.archived && (
          <>
            {!blocked && (
              <Action
                owner={profile.id}
                op={linked ? "unlink" : "link"}
                label={linked ? "Unlink" : "Link"}
                data={data}
                primary
              />
            )}
            {linked && state.incoming.includes(person.username) && "Mutual link"}
            <Action
              owner={profile.id}
              op={blocked ? "unblock" : "block"}
              label={blocked ? "Unblock" : "Block"}
              data={data}
            />
          </>
        )}
      </div>
      {values.interests && <p className={s.meta}>{values.interests}</p>}
      <div id="projects" />
      {values.focus && values.focus!==values.projects && (
        <p>
          <strong>Currently working on</strong> · {values.focus}
        </p>
      )}
      {values.ask && values.ask!==values.focus && (
        <p>
          <strong>Ask me about</strong> · {values.ask}
        </p>
      )}
      {values.figuring_out && <p><strong>Currently figuring out</strong> · {values.figuring_out}</p>}
      {values.collaboration && <p><strong>Collaboration</strong> · {values.collaboration}</p>}
      {values.projects && (
        <section className={s.section}>
          <h2>Projects</h2>
          <p style={{whiteSpace:"pre-line",overflowWrap:"anywhere"}}>{values.projects}</p>
        </section>
      )}
      {!person.example && <Showcase person={person.id} self={self} />}
      <Calendar
        compact={history.length < 12}
        days={Object.fromEntries(history.map((row) => [row.day, row.n]))}
        today={new Date().toISOString().slice(0, 10)}
      />
      {Object.keys(fields).some(
        (k) => !["projects", "focus", "ask", "interests", "figuring_out", "collaboration"].includes(k) && values[k],
      ) && (
        <details className={s.toggle}>
          <summary>Skills, links and more</summary>
          <div className={s.portfolio}>
            {Object.entries(fields).map(([key, label]) => {
              const v = values[key];
              if (!v || ["projects", "focus", "ask", "interests", "figuring_out", "collaboration"].includes(key)) return null;
              return (
                <div key={key} className={s.row}>
                  <strong>{label}</strong>
                  {["github", "orcid", "website", "professional"].includes(key) && /^https:\/\//.test(v) ? (
                    <a href={v} rel="noreferrer nofollow ugc">
                      {v}
                    </a>
                  ) : (
                    <span style={{ overflowWrap: "anywhere" }}>{v}</span>
                  )}
                </div>
              );
            })}
          </div>
          {(values.achievements || values.honors || values.research) && (
            <small>Self-reported qualifications and honors</small>
          )}
        </details>
      )}
      {self && state && (
        <>
          <details className={s.toggle}>
            <summary>Edit interests, projects and links</summary>
            <Action owner={person.id} op="portfolio" label="Save public details">
              <p>
                All fields are optional. Clear a field to hide it. External profiles can reveal your identity.
              </p>
              {Object.entries(fields).map(([key, label]) => (
                <label key={key}>
                  {label}
                  <input
                    name={key}
                    defaultValue={values[key]}
                    maxLength={400}
                    type={["github", "orcid", "website", "professional"].includes(key) ? "url" : "text"}
                  />
                </label>
              ))}
            </Action>
          </details>
          <details className={s.toggle}>
            <summary>Weekly contributions</summary>
            <Link href="/notifications#contributions">Activity and Credit history</Link>
            {[
              [thisWeek, "This week"],
              [lastWeek, "Previous week"],
            ].map(([score, label]) => {
              const record = typeof score === "object" ? score : null;
              return (
                <p key={String(label)}>
                  {String(label)} · {countLabel(record?.contributions ?? 0, "contribution")} over{" "}
                  {countLabel(record?.days ?? 0, "day")}{" "}
                  <span className={s.metric}>· {countLabel(record?.credits ?? 0, "Credit")}</span>
                </p>
              );
            })}
          </details>
          <details className={s.toggle}>
            <summary>Links and private activity</summary>
            {[
              ["Linked", state.linked],
              ["Links", state.incoming],
              ["Blocked", state.blocked],
            ].map(([label, names]) => (
              <div className={s.row} key={String(label)}>
                {label}{" "}
                {(names as string[]).map((name) => (
                  <Link key={name} href={"/u/" + name}>
                    @{name}
                  </Link>
                ))}
              </div>
            ))}
            <p>
              Optional insights count visits to Feed by UTC day. Each visit clears days outside the last 90
              days. Only you can see them. Turning them off erases them.
            </p>
            {state.insights && (
              <p>
                {Object.keys(state.insights).length} days ·{" "}
                {Object.values(state.insights).reduce((a, b) => a + b, 0)} visits
                <br />
                {Object.entries(state.insights)
                  .slice(-7)
                  .map(([day, n]) => day + " (" + n + ")")
                  .join(" · ")}
              </p>
            )}
            <Action
              op={state.insights ? "insights-off" : "insights-on"}
              owner={person.id}
              label={state.insights ? "Turn off and erase" : "Enable private insights"}
            />
            <p>
              Friend invitation · {referral ?? "No request"} · The beta operator reviews requests. No invite
              is sent automatically.
            </p>
            {!["requested", "approved", "expired", "awaiting onboarding"].includes(referral ?? "") && (
              <Action owner={person.id} op="referral" label="Request an invitation" />
            )}
          </details>
        </>
      )}
      <Relays scope="member" subject={person.username} />
    </>
  );
}
