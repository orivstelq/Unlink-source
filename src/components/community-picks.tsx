import { ReadingChoices } from "./reading-choices";
import { excerpt } from "@/lib/excerpt";
import { varied } from "@/lib/recommendations";
import { discoveryPreferences } from "@/server/community/reader-preferences";
import { countLabel } from "@/lib/count-label";
import { briefs } from "@/server/community/contributions";
import Link from "next/link";
import { headers } from "next/headers";
import { member, directory, clubHighlights } from "@/server/community/network";
import { suggestions } from "@/server/community/recommendations";
import { pulsePolls } from "@/server/community/engagement";
import { PollCard } from "@/app/(community)/pulse/poll-card";
import { Avatar, Emblem } from "./identity-mark";

import { memberReveals } from "@/server/community/reveals";
import { ContextSections } from "./context-sections";
import s from "./app-navigation.module.css";

export async function CommunityPicks({ peopleOnly = false }: { peopleOnly?: boolean } = {}) {
  const [{ profile, state }, rows, clubs, headlines, h, briefsToday] = await Promise.all([
    member(),
    suggestions(),
    directory(),
    peopleOnly ? [] : clubHighlights(),
    headers(),
    peopleOnly ? [] : briefs(),
  ]);
  const [poll, issue] =
    profile && !peopleOnly
      ? await Promise.all([
          pulsePolls(h, true, null)
            .then((x) => x.polls[0])
            .catch(() => undefined),
          memberReveals(h, { latest: true })
            .then((x) => x.items[0])
            .catch(() => undefined),
        ])
      : [];
  const people = [
    ...new Map(
      [...rows]
        .sort((a, b) => Number(b.interest) - Number(a.interest))
        .filter((r) => !r.example && !state?.linked.includes(r.username))
        .map((r) => [r.username, r]),
    ).values(),
  ].slice(0, 3);
  const questions = varied(
    rows
      .filter((r) => r.format === "Question" && !r.resolved && !briefsToday.some((b) => b.post === r.id))
      .sort((a, b) => a.replies - b.replies)
      .slice(0, 8),
    0,
    4,
  );
  const resolved = rows.find((r) => r.resolved);
  const feature = rows.filter((r) => !r.resolved && r.format !== "Question" && r.excerpt.length > 70);
  const day = Math.floor(new Date().getTime() / 86400000);
  const chosen = varied(feature, day + 5, 3);
  const muted = profile ? (await discoveryPreferences()).muted : [];
  const eligibleClubs = clubs.filter((c) => !muted.includes("club:" + c.slug));
  const highlighted = eligibleClubs.filter((c) => headlines.some((h) => h.slug === c.slug && h.challenge));
  const choices = highlighted.length ? highlighted : eligibleClubs;
  const club = choices[day % choices.length];
  const challenge = headlines.find((r) => r.slug === club?.slug && r.challenge);
  const library = rows.some((r) => r.example);
  const weekly = briefsToday.find((r) => r.kind === "weekly" && r.state === "Open");
  const sections = {
    weekly: weekly && (
      <section>
        <h2>Weekly Question</h2>
        <Link prefetch={false} href={"/posts/" + weekly.post}>
          {excerpt(weekly.title)}
        </Link>
      </section>
    ),
    people: people.length > 0 && (
      <section>
        <h2>People to link with</h2>
        {people.map((p) => (
          <Link prefetch={false} href={"/u/" + p.username} key={p.username}>
            <Avatar name={p.username} size={26} />
            <span>
              @{p.username}
              {p.club && <small>{clubs.find((c) => c.slug === p.club)?.name}</small>}
            </span>
          </Link>
        ))}
      </section>
    ),
    questions: questions.length > 0 && (
      <ReadingChoices
        heading="Open questions"
        limit={2}
        items={questions.map((p) => ({
          id: p.id,
          node: (
            <Link key={p.id} prefetch={false} href={"/posts/" + p.id}>
              {excerpt(p.title)}
            </Link>
          ),
        }))}
      />
    ),
    spotlight: club && (
      <section>
        <h2>Club spotlight</h2>
        <Link prefetch={false} href={"/clubs/" + club.slug}>
          <Emblem size={32} slug={club.slug} />
          <span>
            {club.name}
            <small>
              {club.capacity === club.members.length
                ? "This club is full."
                : countLabel(club.capacity - club.members.length, "place") + " left"}
            </small>
          </span>
        </Link>
        {challenge && (
          <Link prefetch={false} href={"/posts/" + challenge.id}>
            {excerpt(challenge.title)}
          </Link>
        )}
      </section>
    ),
    worth: !!chosen.length && (
      <ReadingChoices
        heading="Worth reading"
        limit={1}
        items={chosen.map((read) => ({
          id: read.id,
          node: (
            <Link key={read.id} prefetch={false} href={"/posts/" + read.id}>
              <span>
                <strong>{excerpt(read.title)}</strong>
                <small>{excerpt(read.excerpt, 122)}</small>
              </span>
            </Link>
          ),
        }))}
      />
    ),
    solved: resolved && (
      <section>
        <h2>Recently resolved</h2>
        <Link prefetch={false} href={"/posts/" + resolved.id + "#outcome"}>
          {excerpt(resolved.title)}
        </Link>
      </section>
    ),
    poll: poll && profile && (
      <section>
        <h2>Daily Pulse</h2>
        <PollCard poll={poll} profileId={profile.id} />
      </section>
    ),
    reveal: issue && (
      <section>
        <h2>Weekly Reveal</h2>
        <Link prefetch={false} href={"/weekly-reveal?week=" + issue.week}>
          Week of {issue.week}
        </Link>
      </section>
    ),
  };
  return (
    <div className={s.picks}>
      {peopleOnly ? (
        <>
          {sections.people ?? sections.spotlight}
          {sections.questions}
          {sections.worth}
        </>
      ) : (
        <>
          <ContextSections sections={sections} />
        </>
      )}
      {library && (
        <Link className={s.library} href="/guidelines#library">
          About the founding library
        </Link>
      )}
    </div>
  );
}
