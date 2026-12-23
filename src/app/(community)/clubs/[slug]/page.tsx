import {Questions} from "../questions";
import {Opinions} from "../../opinions";
import {ClubMenu} from "../../club-menu";
import Link from "next/link";
import {LocalTime} from "@/components/local-time";
import { countLabel } from "@/lib/count-label";
import { notFound } from "next/navigation";
import { Emblem, Avatar } from "@/components/identity-mark";
import { directory, member, publicDb, clubHighlights, scores } from "@/server/community/network";
import { Action } from "../../member-controls";
import { Relays, Stream, Write } from "../../network";
import s from "../../network.module.css";
import type { Search } from "../../feed-view";

import { ClubChallenges } from "../../challenges";
export default async function ClubPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Search;
}) {
  const { slug } = await params;
  const club = (await directory()).find((c) => c.slug === slug);
  if (!club) notFound();
  const { profile, state } = await member();
  const role = state?.roles[slug] ?? "",
    joined = ["captain", "deputy", "member"].includes(role),
    manage = role === "captain" || role === "deputy";
  const owner = profile?.id,
    linked = state?.clubs.includes(slug);
  const action = (op: string, label: string, name?: string) => (
    <Action
      key={op}
      owner={owner!}
      op={op}
      label={label}
      data={name ? { club: slug, name } : { club: slug }}
    />
  );
  const { tab } = await searchParams;
  const tabs = [
    "All",
    "Discussion",
    "Members",
    "Challenge",
    "Research",
    "Snippet",
    "Editorial",
    "Story",
    "Archive",
  ];
  const [highlights, board] = await Promise.all([
    clubHighlights(),
    club.members.length ? scores("week") : [],
  ]);
  const challenge = highlights.find((h) => h.slug === slug && h.challenge);
  const standings = Array.from(new Set(board.map((r) => r.club).filter(Boolean))).map((key) => {
    const entries = board.filter((r) => r.club === key);
    return {
      key,
      credits: entries.filter((r) => r.days >= 2 && r.contributions >= 3).reduce((n, r) => n + r.credits, 0),
    };
  });
  const totals = standings.find((r) => r.key === slug);
  const view = typeof tab === "string" && tabs.includes(tab) ? tab : "All";
  const db = await publicDb();
  const contributors = view!=="Members"?[]:await db.$queryRaw<
    { username: string; example: boolean }[]
  >`SELECT a.username,a.example FROM community.profiles a
 WHERE NOT a.archived AND EXISTS(SELECT FROM community.posts p WHERE p.profile_id=a.id AND p.club_slug=${slug} AND p.listed AND NOT p.is_reply) ORDER BY a.example,a.username LIMIT 8`;
  const labels: Record<string,string>={All:"Overview",Discussion:"Discussions",Challenge:"Challenges",Snippet:"Code",Story:"Stories"};
  const link=(t:string)=><Link key={t} prefetch={false} href={"?tab="+t} aria-current={view===t?"page":undefined}>{labels[t]??t}</Link>
  return (
    <>
      <Link href="/clubs">All clubs</Link>
      <header className={s.clubHeader}>
        <h1>
          <Emblem slug={slug} size={52} />
          {club.name}
        </h1>
        {totals && totals.credits > 0 && (
          <Link className={s.metric} href="/standings?view=Clubs">
            {Math.round(totals.credits / Math.sqrt(club.members.length))} club Credits this week
          </Link>
        )}
        <p>{club.description}</p>
        <p className={s.meta}>
          Founded <LocalTime value={club.created} dateOnly/>
        </p>
        <div className={s.row}>
          <span className={s.metric}>
            {club.members.length} / {club.capacity} members
            {club.links > 0 && " · " + countLabel(club.links, "Link")}
          </span>
          <span>{{ open: "Open", apply: "By application", invite: "Invite only" }[club.admission]}</span>
          {club.members.length>=club.capacity&&!joined && <span>This club is full.</span>}
          {owner ? (
            <>
              {action(linked ? "unfollow" : "follow", linked ? "Unlink" : "Link")}
              {joined
                ? action("leave", "Leave club")
                : role === "pending"
                  ? action("leave", "Cancel request")
                  : role === "removed"
                    ? null
                    : (club.admission !== "invite" || role === "invited") &&
                      club.members.length < club.capacity && (
                        <Action
                          owner={owner}
                          op="join"
                          data={{ club: slug }}
                          primary
                          label={
                            role === "invited"
                              ? "Accept invitation"
                              : club.admission === "apply"
                                ? "Request to join"
                                : club.members.length
                                  ? "Join club"
                                  : "Join as captain"
                          }
                        />
                      )}
            </>
          ) : (
            <Link href="/sign-in">Sign in to join</Link>
          )}
        </div>
        {club.members
          .filter((m) => view === "Members" || manage || m.role !== "member")
          .map((m) => (
            <div key={m.name} className={s.row}>
              <Avatar name={m.name} size={22} />
              <Link href={"/u/" + m.name}>@{m.name}</Link>
              {m.role}
              {role === "captain" && m.name !== profile?.username && (
                <details>
                  <summary>Manage member</summary>
                  {action("transfer", "Transfer captaincy", m.name)}{" "}
                  {m.role === "deputy"
                    ? action("demote", "Make member", m.name)
                    : action("deputy", "Make deputy", m.name)}{" "}
                  {action("remove", "Remove member", m.name)}
                </details>
              )}
            </div>
          ))}
        {manage && owner && (
          <details>
            <summary>Manage club</summary>
            {role === "captain" && (
              <Action op="policy" owner={owner} data={{ club: slug }} label="Save policy">
                <label>
                  Capacity
                  <input
                    name="capacity"
                    type="number"
                    min={club.members.length}
                    defaultValue={club.capacity}
                    required
                  />
                </label>
                <label>
                  Admission
                  <select name="admission" defaultValue={club.admission}>
                    <option value="open">Open</option>
                    <option value="apply">Application</option>
                    <option value="invite">Invite only</option>
                  </select>
                </label>
              </Action>
            )}
            <Action owner={owner} op="invite" data={{ club: slug }} label="Invite to club">
              <label>
                Member username
                <input name="name" required />
              </label>
            </Action>
            {state?.pending
              .filter((m) => m.club === slug && m.role !== "removed")
              .map((m) => (
                <div key={m.name} className={s.row}>
                  @{m.name} · {m.role} {m.role === "pending" && action("approve", "Approve", m.name)}
                  {action("reject", m.role === "invited" ? "Withdraw" : "Reject", m.name)}
                </div>
              ))}
          </details>
        )}
        {owner && (
          <details>
            <summary>Report club</summary>
            <Action op="report" owner={owner} label="Report" data={{ club: slug }}>
              <Link href="/guidelines">Community guidelines</Link>
              <label>
                Reason
                <textarea required name="body" maxLength={500} />
              </label>
            </Action>
          </details>
        )}
        <div className={s.row}>
          {view === "Members" && contributors.length > 0 && <strong>Contributors</strong>}
          {view === "Members" &&
            contributors.map((p) => (
              <Link key={p.username} href={"/u/" + p.username}>
                @{p.username}
              </Link>
            ))}
        </div>
      </header>
      <nav className={s.clubTabs} aria-label="Club contributions">
       {tabs.slice(0,4).map(link)}
       <ClubMenu key={view} active={tabs.indexOf(view)>3}>{tabs.slice(4).map(link)}</ClubMenu>
      </nav>
      {view==="All" && <Questions club={slug} owner={manage?owner:undefined} blocked={state?.blocked??[]}/>}
      {joined && <Write club={slug} />}
      {view==="All"&&<><div className={s.row}><Link href={"/explore?club="+slug}>Search this club</Link><Link href={"/feed?view=unanswered&club="+slug}>Unanswered</Link><Link href={"/feed?view=filter&club="+slug+"&format=Build+log"}>Build logs</Link></div><Opinions club={slug}/></>}
      <Relays scope="club" subject={slug} />
      {(view === "All" || view === "Challenge") && <ClubChallenges club={slug} />}
      {view === "All" && challenge && (
        <Link className={s.feature} href={"/posts/" + challenge.id}>
          <small>Current challenge</small>
          <strong>{challenge.title}</strong>
          <span>View challenge ↗</span>
        </Link>
      )}
      {view === "Members" && !club.members.length && (
        <p>No members yet. The first person to join becomes captain.</p>
      )}
      {view !== "Members" && (
        <Stream
          options={{
            club: slug,
            limit: 50,
            ...(view === "Archive" ? { view: "archive" } : view !== "All" ? { format: view } : {}),
          }}
        />
      )}
    </>
  );
}
