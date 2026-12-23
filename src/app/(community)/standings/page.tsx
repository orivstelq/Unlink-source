import Link from "next/link";
import { Avatar, Emblem } from "@/components/identity-mark";
import { scores, directory, publicDb, member } from "@/server/community/network";
import { Stream } from "../network";
import type { Search } from "../feed-view";
import s from "../network.module.css";
export default async function Standings({ searchParams }: { searchParams: Search }) {
  const q = await searchParams;
  const period =
    q.view === "Rising"
      ? "week"
      : typeof q.period === "string" && ["week", "previous", "month", "season", "all"].includes(q.period)
        ? q.period
        : "week";
  const view =
    typeof q.view === "string" && ["Members", "Clubs", "Helpful", "Rising", "Projects"].includes(q.view)
      ? q.view
      : "Members";
  const { profile } = await member();
  const field = typeof q.field === "string" && /^[a-z0-9-]{1,64}$/.test(q.field) ? q.field : null;
  const fields = await (
    await publicDb()
  ).field.findMany({ where: { status: "active" }, take: 60, select: { name: true, slug: true } });
  const [all, clubs, previous] = await Promise.all([
    view === "Projects" ? [] : scores(period, field),
    directory(),
    view === "Rising" ? scores("previous", field) : [],
  ]);
  const eligible = all.filter((p) => p.days >= 2 && p.contributions >= 3);
  const links = (label: string) => "?" + new URLSearchParams({ view: label, period, field: field ?? "" });
  const rows =
    view === "Clubs"
      ? clubs.flatMap((c) => {
          const players = eligible.filter((p) => p.club === c.slug);
          if (!players.length) return [];
          return [
            {
              name: c.name,
              href: "/clubs/" + c.slug,
              n: players.reduce((n, p) => n + p.contributions, 0),
              value: Math.round(players.reduce((n, p) => n + p.credits, 0) / Math.sqrt(c.members.length)),
            },
          ];
        })
      : eligible.map((p) => ({
          name: "@" + p.username,
          href: "/u/" + p.username,
          n: p.contributions,
          value:
            view === "Helpful"
              ? p.helpful
              : view === "Rising"
                ? p.credits - (previous.find((x) => x.username === p.username)?.credits ?? 0)
                : p.credits,
        }));
  const sorted = rows.filter((r) => r.value > 0).sort((a, b) => b.value - a.value);
  return (
    <>
      <h1>Standings</h1>
      <p className={s.quiet}>
        Quiet mode hides scores. Change it in <Link href="/feed">Feed</Link>.
      </p>
      <nav className={s.sections} aria-label="Rankings">
        {["Members", "Clubs", "Helpful", "Rising", "Projects"].map((v) => (
          <Link key={v} href={links(v)} aria-current={view === v ? "page" : undefined}>
            {v}
          </Link>
        ))}
      </nav>
      <details className={s.toggle}>
        <summary>
          {
            (
              {
                week: "This week",
                previous: "Previous week",
                month: "This month",
                season: "This quarter",
                all: "All time",
              } as Record<string, string>
            )[period]
          }{" "}
          · {fields.find((f) => f.slug === field)?.name ?? "All fields"} · {view}
        </summary>
        <form className={s.controls}>
          <input type="hidden" name="view" value={view} />
          {view !== "Rising" && (
            <select aria-label="Period" name="period" defaultValue={period}>
              <option value="week">This week</option>
              <option value="previous">Previous week</option>
              <option value="month">This month</option>
              <option value="season">This quarter</option>
              <option value="all">All time</option>
            </select>
          )}
          <select aria-label="Field" name="field" defaultValue={field ?? ""}>
            <option value="">All fields</option>
            {fields.map((f) => (
              <option value={f.slug} key={f.slug}>
                {f.name}
              </option>
            ))}
          </select>
          <button className={s.action}>Apply</button>
        </form>
      </details>
      {view === "Projects" ? (
        <>
          <p>Reviewed build logs and snippets</p>
          <Stream options={{ view: "projects", field: field ?? undefined, period }} />
        </>
      ) : (
        <>
          {sorted.length ? (
            <div className={s.scroll + " " + s.metric}>
              <table className={s.table}>
                <thead>
                  <tr>
                    <th>Rank</th>
                    <th>{view === "Clubs" ? "Club" : "Member"}</th>
                    <th>Contributions</th>
                    <th>
                      {view === "Helpful" ? "Days helping" : view === "Rising" ? "Credit change" : "Credits"}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {sorted.map((r, i) => (
                    <tr key={r.name} aria-current={r.name === "@" + profile?.username ? "true" : undefined}>
                      <td>{i + 1}</td>
                      <td>
                        <Link href={r.href}>
                          {view === "Clubs" ? (
                            <Emblem size={22} slug={r.href.slice(7)} />
                          ) : (
                            <Avatar size={24} name={r.name.slice(1)} />
                          )}
                          {r.name}
                        </Link>
                      </td>
                      <td>{r.n}</td>
                      <td>{r.value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>No qualifying contributions yet. Standings start at three contributions across two days. <Link href="/clubs">Find a club</Link></p>
          )}
        </>
      )}
      <details id="credits" className={s.section}>
        <summary>How Credits work</summary>
        <p>
          Distinct Signals account for 30%, meaningful replies received 20%, private saves 15%, reviewed
          projects and research 20%, active days 10% and days helping others 5%. Each category has diminishing
          returns. New scores build over three days.
        </p>
        <p>
          Completed challenges earn 3 Credits. A discussion resolved after a substantive member reply and a
          qualifying referral each earn 2. Each bonus applies once per week.
        </p>
        <p>
          Reactions from the same club, reciprocal reactions, self-interactions and fictional profiles are
          excluded. Club totals are divided by the square root of active membership. Rising compares this week
          with last week.
        </p>
      </details>
    </>
  );
}
