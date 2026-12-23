import { feedPath, feedViews } from "@/lib/feed-views";
import Link from "next/link";
import { directory, member } from "@/server/community/network";
import { listPublicRooms } from "@/server/db/content";
import { runtimeDatabaseTarget } from "@/server/db/clients";
import { fieldDirectory } from "@/server/db/fields";
import { ClubRail } from "./network";
import { ReadingHistory } from "@/components/reading-history";
import { Preferences } from "./preferences";
import { FeedPreference } from "@/components/feed-preference";
import { Filters } from "./feed-tools";
import s from "./social.module.css";
export const formats = [
  "Discussion",
  "Question",
  "Research",
  "Career",
  "Build log",
  "Snippet",
  "Story",
  "Challenge",
  "Editorial",
  "Poll",
  "Peer review",
  "Time capsule",
];
export async function FeedNav({
  view = "",
  rail = true,
  selected,
}: {
  view?: string;
  rail?: boolean;
  selected?: { format?: string; club?: string; field?: string; room?: string; days?: number };
}) {
  const [{ profile, state }, clubs, rooms, fields] = await Promise.all([
    member(),
    directory(),
    view === "explore" ? [] : listPublicRooms(runtimeDatabaseTarget()),
    view === "explore"
      ? { items: [] }
      : fieldDirectory(new URLSearchParams({ limit: "50" }), runtimeDatabaseTarget()),
  ]);
  return (
    <>
      {rail && <ClubRail />}
      <div className={s.tabLine}>
        <nav aria-label="Feed view" className={s.tabs}>
          {feedViews.map(([key, title]) => (
            <Link
              key={title}
              prefetch={false}
              aria-current={view === key ? "page" : undefined}
              href={feedPath(key)}
            >
              {title}
            </Link>
          ))}
        </nav>
        {view !== "explore" && (
          <Filters>
            <div className={s.choices}>
              <Link href="/feed">All posts</Link>
              <Link href="/feed?view=filter&format=Career">Careers</Link>
              <Link href="/feed?view=linked">Linked</Link>
              {profile && <Link href="/settings/interests">Your interests</Link>}
              <Link href="/feed?format=field-note">Field Notes</Link>
              <Link href="/feed?format=crossroads">Crossroads</Link>
              {Object.entries({
                unanswered: "Unanswered",
                underrated: "Underrated",
                late: "Late Night",
                research: "Research",
                reading: "Editorial",
                projects: "Build logs",
                review: "Blind Review",
                capsules: "Time Capsule",
                random: "Random",
              }).map(([k, v]) => (
                <Link key={k} prefetch={false} href={"/feed?view=" + k}>
                  {v}
                </Link>
              ))}
              <Link href="/explore?view=pending">Open Loops</Link>
              <Link href="/explore?view=updates">Recently updated</Link>
            </div>
            <form action="/feed" className={s.refine}>
              <input type="hidden" name="view" value="filter" />
              <label>
                Post type
                <select name="format" defaultValue={selected?.format}>
                  <option value="">All types</option>
                  {formats.map((f) => (
                    <option key={f}>{f}</option>
                  ))}
                </select>
              </label>
              <label>
                Club
                <select name="club" defaultValue={selected?.club}>
                  <option value="">All clubs</option>
                  {clubs.map((c) => (
                    <option key={c.slug} value={c.slug}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Room
                <select name="room" defaultValue={selected?.room || ""}>
                  <option value="">All Rooms</option>
                  {rooms.map((r) => (
                    <option key={r.slug} value={r.slug}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Field
                <select name="field" defaultValue={selected?.field || ""}>
                  <option value="">All fields</option>
                  {fields.items.map((r) => (
                    <option key={r.slug} value={r.slug}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Posted
                <select name="days" defaultValue={selected?.days || ""}>
                  <option value="">Any time</option>
                  <option value="1">Last 24 hours</option>
                  <option value="7">Last week</option>
                  <option value="30">Last month</option>
                </select>
              </label>
              <button>Apply filters</button>
              <Link href="/feed">Reset</Link>
            </form>
            {profile && <FeedPreference />}
            <Preferences owner={state?.insights ? profile?.id : undefined} />
            <details>
              <summary>Reading history</summary>
              <ReadingHistory controls />
            </details>
          </Filters>
        )}
      </div>
    </>
  );
}
