import Link from "next/link";
import { moderatorHeaders } from "../access";
import { currentIdentity, currentPublicProfile } from "@/server/auth/identity";
import { getModerationDatabase, runtimeDatabaseTarget } from "@/server/db/clients";
import { Action } from "../../member-controls";
import s from "../../network.module.css";
export default async function ClubModeration() {
  const h = await moderatorHeaders();
  const { sessionId } = await currentIdentity(h);
  const profile = await currentPublicProfile(h);
  const db = await getModerationDatabase(runtimeDatabaseTarget());
  const [data] = await db.$queryRaw<
    { queue: { slug: string; name: string; reason: string | null; suspended: boolean }[] }[]
  >`SELECT community.club_review(${sessionId}::uuid,NULL,'queue',NULL) AS queue`;
  return (
    <>
      <Link href="/moderation">Moderation</Link>
      <h1>Club reports</h1>
      <p>
        Pausing removes the club from the directory and stops new club activity. Public Room posts are
        moderated separately.
      </p>
      {!data.queue.length && <p>No reports or paused clubs.</p>}
      {data.queue.map((item, i) => (
        <section key={i} className={s.section}>
          <h2>{item.name}</h2>
          <p>{item.reason ?? "Paused"}</p>
          {profile && (
            <Action op="moderate" owner={profile.id} data={{ club: item.slug }} label="Record decision">
              <label>
                Decision
                <select name="decision">
                  <option value="dismiss">Dismiss open reports for this club</option>
                  {item.suspended ? (
                    <option value="restore">Restore club</option>
                  ) : (
                    <option value="pause">Pause club</option>
                  )}
                </select>
              </label>
              <label>
                Reason
                <textarea name="reason" required maxLength={500} />
              </label>
            </Action>
          )}
        </section>
      ))}
    </>
  );
}
